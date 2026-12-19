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
// Build the catalog from active listings and hide past or reserved times.
const getAvailableListings = async (req, res) => {
    try {
        const listings = await TutoringListing.find({ isActive: true })
            .populate('tutor', 'name email')
            .sort({ createdAt: -1 });

        const listingIds = listings.map(listing => listing._id);

        // A reserved slot disappears from the catalog even while its request is waiting for approval.
        const bookedRequests = await SessionRequest.find({
            listing: { $in: listingIds },
            status: { $in: ['Pending', 'Accepted', 'Completed'] }
        }).select('listing slotId');

        // Pair the listing ID with the slot ID for a quick membership check during filtering.
        const bookedSlots = new Set(
            bookedRequests.map(request =>
                `${request.listing}:${request.slotId}`
            )
        );

        // Work on ordinary objects so hiding unavailable slots in this response leaves saved schedules intact.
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
// Turn a student's chosen slot into a pending booking and notify the tutor in the same transaction.
async function createSessionRequest(req, res) {
    try {
        const { listingId, slotId, message } = req.body ?? {};

        if (!listingId || !slotId) {
            throw new BookingError(400, 'Listing ID and time slot ID are required.');
        }

        // Reject malformed IDs before asking Mongoose to look them up.
        if (
            !mongoose.isObjectIdOrHexString(listingId) ||
            !mongoose.isObjectIdOrHexString(slotId) ||
            (message != null && typeof message !== 'string')
        ) {
            throw new BookingError(400, 'Invalid listing ID, time slot ID or message.');
        }

        // This lookup only selects the guard. The authoritative reads follow the guard write.
        // Look up the tutor first to choose the shared transaction guard for this request.
        const owner = await TutoringListing.findById(listingId).select('tutor').lean();

        const sessionRequest = await bookingProtection.withTutorBookingTransaction(
            getTutorId(owner),
            // The callback receives a MongoDB session. Passing it to each read and write keeps them together.
            async session => {
                // Check again inside the transaction because the listing may have changed since the first lookup.
                const listing = await loadListing(listingId, owner.tutor, session);

                if (!listing.isActive) throw missingListing();

                // The student and tutor must be different users even though one account can perform either role.
                if (String(listing.tutor) === req.user.id) {
                    throw new BookingError(400, 'You cannot request your own tutoring session.');
                }

                const slot = getAvailableSlot(listing, slotId);

                if (slot.startsAt <= new Date()) {
                    throw new BookingError(400, 'You cannot request a session in the past.');
                }

                // Reject an exact duplicate before creating the request. Tutor-wide clashes are also checked on approval.
                if (await findExactSlotReservation({ listingId, slotId }, session)) {
                    throw new BookingError(400, 'This time slot has already been requested.');
                }

                // Copy the agreed time and price so later listing edits do not redefine this booking.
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

                // Pass the same database session to the notification service so both writes commit or roll back together.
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
// Load this student's bookings and the availability information needed by the reschedule form.
const getMySessions = async (req, res) => {
    try {
        // Start with the logged-in student's bookings and load the listing and tutor for each card.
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

        // Expose the saved revision so the next action can detect a stale screen.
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

        // Group occupied slot IDs by listing for quick checks in the reschedule menu.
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

        // A tutor can own several listings. Combine busy times across them to avoid offering a clash.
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

                // Skip incomplete historical records when no reliable interval can be shown.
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
// Change the time on the existing request. The tutor must approve the new time again.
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

        // Supply the rules specific to moving a booking to the shared student update function.
        const sessionRequest = await changeStudentBooking(
            req,
            'reschedule',
            eventTypes.RESCHEDULED,
            expectedRevision,
            // Compare the proposed slot with the saved one before doing additional availability queries.
            async (current, listing, session) => {
                if (String(current.slotId) === newSlotId.toLowerCase()) {
                    throw new BookingError(400, 'Please choose a different time slot than your current booking.');
                }

                if (!listing.isActive) throw missingListing();

                const slot = getAvailableSlot(listing, newSlotId);

                if (slot.startsAt <= new Date()) {
                    throw new BookingError(400, 'Cannot reschedule to a past time slot.');
                }

                // Check both the chosen slot and the tutor's other commitments before agreeing to a new time.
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

                // Reset approval because the tutor agreed to the previous schedule.
                return {
                    slotId: slot._id,
                    scheduledAt: slot.startsAt,
                    scheduledEndAt: slot.endsAt,
                    status: 'Pending'
                };
            }
        );

        // Update external calendars after the database change so a Google failure cannot roll it back.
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
// Close an upcoming booking while retaining its history for both participants.
async function cancelSessionRequest(req, res) {
    try {
        const expectedRevision = parseExpectedRevision(req.body);

        // Use the shared transaction checks even though cancellation needs no replacement slot.
        const sessionRequest = await changeStudentBooking(
            req,
            'cancel',
            eventTypes.CANCELLED,
            expectedRevision,
            () => ({ status: 'Cancelled' })
        );

        // Ask Google to remove linked events after cancellation. A sync error is logged separately.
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

        // Report the refund policy with the updated booking so the student can see both outcomes.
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

// Read the slot, status and version the student saw. If supplied, they must form a complete set.
function parseExpectedRevision(body) {
    const { expectedSlotId, expectedStatus, expectedVersion } = body ?? {};
    const provided =
        expectedSlotId !== undefined ||
        expectedStatus !== undefined ||
        expectedVersion !== undefined;

    if (!provided) {
        return null;
    }

    // A partially supplied revision cannot identify which version the browser displayed.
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

// Share ownership, timing and version checks between cancellation and rescheduling.
async function changeStudentBooking(req, action, type, expectedRevision, getChanges) {
    const { id } = req.params;
    const studentId = req.user.id;

    if (!mongoose.isObjectIdOrHexString(id)) {
        throw new BookingError(400, 'Invalid session request ID.');
    }

    // Remember the revision this operation first saw (or browser-observed revision).
    // Read the initial booking to check ownership and find the tutor whose changes must be coordinated.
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

    // A student can still cancel if the listing was removed and there is no longer a tutor to notify.
    const orphanCancellation = !owner && type === eventTypes.CANCELLED;

    // Read the booking again inside the transaction because another request may have updated it while we waited.
    const applyChange = async session => {
        const current = await SessionRequest.findById(id).session(session).lean();

        assertStudentOwner(current, studentId, action);

        const matchSlotId = expectedRevision ? expectedRevision.expectedSlotId : String(expected.slotId);
        const matchStatus = expectedRevision ? expectedRevision.expectedStatus : expected.status;
        const matchVersion = expectedRevision ? expectedRevision.expectedVersion : expected.__v;

        // Compare against the original screen or initial read so a newer decision is preserved.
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

        // Recheck time after the operation's database lookups because the session might have started.
        const changes = await getChanges(current, listing, session);

        if (current.scheduledAt <= new Date()) {
            throw new BookingError(400, `Cannot ${action} a session that has already started or passed.`);
        }

        if (changes.scheduledAt && changes.scheduledAt <= new Date()) {
            throw new BookingError(400, 'Cannot reschedule to a past time slot.');
        }

        // Include the old values in the write condition and increment the version for the next caller.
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

        // Only a booking with a known listing has a reliable notification recipient.
        if (!orphanCancellation) {
            await notificationService.notifyBookingEvent(
                { requestId: updated._id, type },
                session
            );
        }

        return updated;
    };

    // Without a tutor record to coordinate on, an orphan cancellation uses a regular transaction.
    return orphanCancellation
        ? bookingProtection.withBookingTransaction(applyChange)
        : bookingProtection.withTutorBookingTransaction(getTutorId(owner), applyChange);
}

// Distinguish a missing booking from an existing one owned by a different student.
function assertStudentOwner(booking, studentId, action) {
    if (!booking) {
        throw new BookingError(404, 'Session request not found.');
    }

    if (String(booking.student) !== studentId) {
        throw new BookingError(403, `Not authorized to ${action} this session.`);
    }
}

// Read the listing in the same transaction and confirm that the expected tutor still owns it.
async function loadListing(id, tutor, session) {
    const listing = await TutoringListing.findById(id).session(session);

    if (!listing) throw missingListing();

    if (String(listing.tutor) !== String(tutor)) {
        throw changedBooking();
    }

    return listing;
}

// Resolve an embedded slot by ID and check its dates before using them in a booking.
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

// Require a listing before extracting the tutor ID used to coordinate booking changes.
function getTutorId(listing) {
    if (!listing) throw missingListing();
    return listing.tutor;
}

// Give the caller a consistent 404 when the listing cannot be booked.
function missingListing() {
    return new BookingError(404, 'Tutoring listing not found or inactive.');
}

// Return a conflict so the browser can reload the version that won the race.
function changedBooking() {
    return new BookingError(409, 'This session was modified concurrently. Please refresh and try again.');
}

// Keep the intended HTTP status for booking errors and hide unexpected database details.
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
