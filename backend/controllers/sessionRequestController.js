const mongoose = require('mongoose');
const SessionRequest = require('../models/SessionRequest');
const TutoringListing = require('../models/TutoringListing');
const { eventTypes } = require('../models/Notification');
const notificationService = require('../services/notificationService');
const calendarSyncService = require('../services/calendarSyncService');
const paymentService = require('../services/paymentService');
const bookingProtection = require('../services/bookingProtection');
const { BookingError, findExactSlotReservation, getBookingInterval, isValidInterval } = bookingProtection;

const requestStatuses = SessionRequest.schema.path('status').enumValues;

// 1. Get all available tutoring listings
const getAvailableListings = async (req, res) => {
    try {
        const listings = await TutoringListing.find({ isActive: true })
            .populate('tutor', 'name email')
            .sort({ createdAt: -1 });

        const listingIds = listings.map(listing => listing._id);

        const bookedRequests = await SessionRequest.find({
            listing: { $in: listingIds },
            status: { $in: ['Pending', 'Accepted', 'Completed'] }
        }).select('listing slotId');

        const bookedSlots = new Set(
            bookedRequests.map(request =>
                `${request.listing}:${request.slotId}`
            )
        );

        const availableListings = listings.map(listing => {
            const listingObject = listing.toObject();

            listingObject.availableSlots = listing.availableSlots.filter(slot =>
                !bookedSlots.has(`${listing._id}:${slot._id}`) &&
                new Date(slot.startsAt) > new Date()
            );

            return listingObject;
        });

        res.status(200).json({
            message: 'Available tutoring listings retrieved successfully',
            listings: availableListings
        });
    } catch (error) {
        console.error('Get available listings error:', error);
        res.status(500).json({
            message: 'Server error while retrieving tutoring listings.'
        });
    }
};

// 2. Request a tutoring session
async function createSessionRequest(req, res) {
    try {
        const { listingId, slotId, message } = req.body ?? {};

        if (!listingId || !slotId) {
            throw new BookingError(400, 'Listing ID and time slot ID are required.');
        }

        if (
            !mongoose.isObjectIdOrHexString(listingId) ||
            !mongoose.isObjectIdOrHexString(slotId) ||
            (message != null && typeof message !== 'string')
        ) {
            throw new BookingError(400, 'Invalid listing ID, time slot ID or message.');
        }

        // This lookup only selects the guard. The authoritative reads follow the guard write.
        const owner = await TutoringListing.findById(listingId).select('tutor').lean();

        const sessionRequest = await bookingProtection.withTutorBookingTransaction(
            getTutorId(owner),
            async session => {
                const listing = await loadListing(listingId, owner.tutor, session);

                if (!listing.isActive) throw missingListing();

                if (String(listing.tutor) === req.user.id) {
                    throw new BookingError(400, 'You cannot request your own tutoring session.');
                }

                const slot = getAvailableSlot(listing, slotId);

                if (slot.startsAt <= new Date()) {
                    throw new BookingError(400, 'You cannot request a session in the past.');
                }

                if (await findExactSlotReservation({ listingId, slotId }, session)) {
                    throw new BookingError(400, 'This time slot has already been requested.');
                }

                const booking = new SessionRequest({
                    listing: listing._id,
                    student: req.user.id,
                    slotId: slot._id,
                    scheduledAt: slot.startsAt,
                    scheduledEndAt: slot.endsAt,
                    message: message?.trim() || '',
                    price: listing.price ?? 0
                });

                await booking.save({ session });

                await notificationService.notifyBookingEvent(
                    { requestId: booking._id, type: eventTypes.REQUESTED },
                    session
                );

                return booking;
            }
        );

        res.status(201).json({
            message: 'Tutoring session requested successfully!',
            sessionRequest
        });
    } catch (error) {
        sendBookingError(res, error, 'Server error while creating session request.');
    }
}

// 3. Get the logged-in student's session requests
const getMySessions = async (req, res) => {
    try {
        const sessionDocs = await SessionRequest.find({ student: req.user.id })
            .populate({
                path: 'listing',
                select: 'title subject description mode tutor availableSlots isActive',
                populate: {
                    path: 'tutor',
                    select: 'name email'
                }
            })
            .sort({ createdAt: -1 });

        const sessions = sessionDocs.map(doc => {
            const raw = typeof doc.toObject === 'function' ? doc.toObject() : doc;
            return {
                ...raw,
                scheduledEndAt: getBookingInterval(raw)?.endsAt ?? raw.scheduledEndAt ?? null,
                version: raw.__v ?? 0
            };
        });

        const listingIds = [
            ...new Set(
                sessions
                    .map(session => session.listing?._id?.toString())
                    .filter(Boolean)
            )
        ];

        const bookedSlotsByListing = {};

        if (listingIds.length > 0) {
            const bookedRequests = await SessionRequest.find({
                listing: { $in: listingIds },
                status: { $in: ['Pending', 'Accepted', 'Completed'] }
            }).select('listing slotId');

            for (const bookedRequest of bookedRequests) {
                const listingId = bookedRequest.listing.toString();
                const slotId = bookedRequest.slotId.toString();

                if (!bookedSlotsByListing[listingId]) {
                    bookedSlotsByListing[listingId] = [];
                }

                if (!bookedSlotsByListing[listingId].includes(slotId)) {
                    bookedSlotsByListing[listingId].push(slotId);
                }
            }
        }

        const tutorIds = [
            ...new Set(
                sessions
                    .map(session => session.listing?.tutor?._id?.toString())
                    .filter(Boolean)
            )
        ];

        const tutorBusyIntervals = {};

        if (tutorIds.length > 0) {
            const tutorListings = await TutoringListing.find({
                tutor: { $in: tutorIds }
            }).select('_id tutor').lean();

            const tutorByListingId = new Map(
                tutorListings.map(item => [String(item._id), String(item.tutor)])
            );

            if (tutorListings.length > 0) {
                const busyBookings = await SessionRequest.find({
                    listing: { $in: tutorListings.map(item => item._id) },
                    status: { $in: ['Accepted', 'Completed'] }
                })
                    .populate({ path: 'listing', select: 'availableSlots' })
                    .lean();

                for (const busy of busyBookings) {
                    const interval = getBookingInterval(busy);
                    const tId = tutorByListingId.get(String(busy.listing?._id ?? busy.listing));
                    if (!interval || !tId) continue;

                    if (!tutorBusyIntervals[tId]) {
                        tutorBusyIntervals[tId] = [];
                    }

                    tutorBusyIntervals[tId].push({
                        requestId: String(busy._id),
                        startsAt: interval.startsAt,
                        endsAt: interval.endsAt
                    });
                }
            }
        }

        res.status(200).json({
            message: 'Your session requests retrieved successfully',
            sessions,
            bookedSlotsByListing,
            tutorBusyIntervals
        });
    } catch (error) {
        console.error('Get my sessions error:', error);
        res.status(500).json({
            message: 'Server error while retrieving your sessions.'
        });
    }
};

// 4. Reschedule a tutoring session (Use Case 5)
async function rescheduleSessionRequest(req, res) {
    try {
        const newSlotId = req.body?.slotId;

        if (!newSlotId) {
            throw new BookingError(400, 'Please select a new time slot.');
        }

        if (!mongoose.isObjectIdOrHexString(newSlotId)) {
            throw new BookingError(400, 'Invalid time slot ID.');
        }

        const expectedRevision = parseExpectedRevision(req.body);

        const sessionRequest = await changeStudentBooking(
            req,
            'reschedule',
            eventTypes.RESCHEDULED,
            expectedRevision,
            async (current, listing, session) => {
                if (String(current.slotId) === newSlotId.toLowerCase()) {
                    throw new BookingError(400, 'Please choose a different time slot than your current booking.');
                }

                if (!listing.isActive) throw missingListing();

                const slot = getAvailableSlot(listing, newSlotId);

                if (slot.startsAt <= new Date()) {
                    throw new BookingError(400, 'Cannot reschedule to a past time slot.');
                }

                if (await findExactSlotReservation({
                    listingId: listing._id,
                    slotId: slot._id,
                    excludeRequestId: current._id
                }, session)) {
                    throw new BookingError(400, 'This time slot has already been booked.');
                }

                await bookingProtection.assertTutorAvailability(
                    listing.tutor,
                    { _id: current._id, listing, slotId: slot._id },
                    { startsAt: slot.startsAt, endsAt: slot.endsAt },
                    session
                );

                return {
                    slotId: slot._id,
                    scheduledAt: slot.startsAt,
                    scheduledEndAt: slot.endsAt,
                    status: 'Pending'
                };
            }
        );

        await calendarSyncService.syncBookingCalendar(sessionRequest._id).catch(err => {
            console.error('Calendar sync after reschedule failed:', err.message);
        });

        res.status(200).json({
            message: 'Session rescheduled successfully! Status reset to Pending.',
            sessionRequest
        });
    } catch (error) {
        sendBookingError(res, error, 'Server error while rescheduling session.');
    }
}

// 5. Cancel a tutoring session (Use Case 5)
async function cancelSessionRequest(req, res) {
    try {
        const expectedRevision = parseExpectedRevision(req.body);

        const sessionRequest = await changeStudentBooking(
            req,
            'cancel',
            eventTypes.CANCELLED,
            expectedRevision,
            () => ({ status: 'Cancelled' })
        );

        await calendarSyncService.syncBookingCalendar(sessionRequest._id).catch(err => {
            console.error('Calendar sync after cancellation failed:', err.message);
        });

        // Paid session: full refund 24h+ before the start, no refund after that
        const refund = sessionRequest.price > 0
            ? await paymentService.handleBookingClosed({
                sessionRequestId: sessionRequest._id,
                reason: 'student_cancelled',
                scheduledAt: sessionRequest.scheduledAt
            })
            : null;

        res.status(200).json({
            message: refund?.refunded
                ? 'Session cancelled. Your payment will be refunded in full.'
                : refund?.policy === 'late_cancellation'
                    ? 'Session cancelled. It was less than 24 hours before the start, so the payment is not refunded.'
                    : 'Session cancelled successfully.',
            sessionRequest,
            ...(refund && refund.policy !== 'no_payment' && { refund })
        });
    } catch (error) {
        sendBookingError(res, error, 'Server error while cancelling session.');
    }
}

function parseExpectedRevision(body) {
    const { expectedSlotId, expectedStatus, expectedVersion } = body ?? {};
    const provided =
        expectedSlotId !== undefined ||
        expectedStatus !== undefined ||
        expectedVersion !== undefined;

    if (!provided) {
        return null;
    }

    if (
        typeof expectedSlotId !== 'string' ||
        !mongoose.isObjectIdOrHexString(expectedSlotId) ||
        !requestStatuses.includes(expectedStatus) ||
        !Number.isSafeInteger(expectedVersion) ||
        expectedVersion < 0
    ) {
        throw new BookingError(400, 'Provide a valid expectedSlotId, expectedStatus and expectedVersion.');
    }

    return {
        expectedSlotId: expectedSlotId.toLowerCase(),
        expectedStatus,
        expectedVersion
    };
}

async function changeStudentBooking(req, action, type, expectedRevision, getChanges) {
    const { id } = req.params;
    const studentId = req.user.id;

    if (!mongoose.isObjectIdOrHexString(id)) {
        throw new BookingError(400, 'Invalid session request ID.');
    }

    // Remember the revision this operation first saw (or browser-observed revision).
    const expected = await SessionRequest.findById(id).lean();

    assertStudentOwner(expected, studentId, action);

    if (
        expectedRevision &&
        (
            String(expected.slotId) !== expectedRevision.expectedSlotId ||
            expected.status !== expectedRevision.expectedStatus ||
            (expected.__v ?? 0) !== expectedRevision.expectedVersion
        )
    ) {
        throw changedBooking();
    }

    const owner = await TutoringListing.findById(expected.listing)
        .select('tutor')
        .lean();

    const orphanCancellation = !owner && type === eventTypes.CANCELLED;

    const applyChange = async session => {
        const current = await SessionRequest.findById(id).session(session).lean();

        assertStudentOwner(current, studentId, action);

        const matchSlotId = expectedRevision ? expectedRevision.expectedSlotId : String(expected.slotId);
        const matchStatus = expectedRevision ? expectedRevision.expectedStatus : expected.status;
        const matchVersion = expectedRevision ? expectedRevision.expectedVersion : expected.__v;

        if (
            (expectedRevision ? (current.__v ?? 0) !== matchVersion : current.__v !== matchVersion) ||
            current.status !== matchStatus ||
            String(current.slotId) !== matchSlotId ||
            String(current.listing) !== String(expected.listing)
        ) {
            throw changedBooking();
        }

        if (!['Pending', 'Accepted'].includes(current.status)) {
            throw new BookingError(400, `Cannot ${action} a session with status "${current.status}".`);
        }

        if (current.scheduledAt <= new Date()) {
            throw new BookingError(400, `Cannot ${action} a session that has already started or passed.`);
        }

        let listing;

        if (orphanCancellation) {
            if (await TutoringListing.findById(current.listing).session(session)) {
                throw changedBooking();
            }
        } else {
            listing = await loadListing(current.listing, owner.tutor, session);
        }

        const changes = await getChanges(current, listing, session);

        if (current.scheduledAt <= new Date()) {
            throw new BookingError(400, `Cannot ${action} a session that has already started or passed.`);
        }

        if (changes.scheduledAt && changes.scheduledAt <= new Date()) {
            throw new BookingError(400, 'Cannot reschedule to a past time slot.');
        }

        const updated = await SessionRequest.findOneAndUpdate(
            {
                _id: current._id,
                student: studentId,
                listing: current.listing,
                status: current.status,
                slotId: current.slotId,
                __v: current.__v ?? { $exists: false }
            },
            {
                $set: changes,
                $inc: { __v: 1 }
            },
            {
                returnDocument: 'after',
                runValidators: true,
                session
            }
        );

        if (!updated) throw changedBooking();

        if (!orphanCancellation) {
            await notificationService.notifyBookingEvent(
                { requestId: updated._id, type },
                session
            );
        }

        return updated;
    };

    return orphanCancellation
        ? bookingProtection.withBookingTransaction(applyChange)
        : bookingProtection.withTutorBookingTransaction(getTutorId(owner), applyChange);
}

function assertStudentOwner(booking, studentId, action) {
    if (!booking) {
        throw new BookingError(404, 'Session request not found.');
    }

    if (String(booking.student) !== studentId) {
        throw new BookingError(403, `Not authorized to ${action} this session.`);
    }
}

async function loadListing(id, tutor, session) {
    const listing = await TutoringListing.findById(id).session(session);

    if (!listing) throw missingListing();

    if (String(listing.tutor) !== String(tutor)) {
        throw changedBooking();
    }

    return listing;
}

function getAvailableSlot(listing, slotId) {
    const slot = listing.availableSlots.id(slotId);

    if (!slot) {
        throw new BookingError(404, 'Selected time slot not found.');
    }

    if (!isValidInterval(slot.startsAt, slot.endsAt)) {
        throw new BookingError(409, 'The selected time slot has an invalid schedule.');
    }

    return slot;
}

function getTutorId(listing) {
    if (!listing) throw missingListing();
    return listing.tutor;
}

function missingListing() {
    return new BookingError(404, 'Tutoring listing not found or inactive.');
}

function changedBooking() {
    return new BookingError(409, 'This session was modified concurrently. Please refresh and try again.');
}

function sendBookingError(res, error, fallback) {
    if (error instanceof BookingError) {
        return res.status(error.status).json({ message: error.message });
    }

    return res.status(500).json({ message: fallback });
}

module.exports = {
    getAvailableListings,
    createSessionRequest,
    getMySessions,
    rescheduleSessionRequest,
    cancelSessionRequest
};
