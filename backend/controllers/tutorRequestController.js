const mongoose = require('mongoose');
const SessionRequest = require('../models/SessionRequest');
const TutoringListing = require('../models/TutoringListing');
const bookingProtection = require('../services/bookingProtection');
const { eventTypes } = require('../models/Notification');
const notificationService = require('../services/notificationService');
const calendarSyncService = require('../services/calendarSyncService');
const paymentService = require('../services/paymentService');
const { BookingError, getBookingInterval, getOriginalSlot } = bookingProtection;

const requestStatuses = SessionRequest.schema.path('status').enumValues;
const tutorStatusEvents = {
    Accepted: eventTypes.ACCEPTED,
    Rejected: eventTypes.REJECTED,
    Completed: eventTypes.COMPLETED
};
const staleMessage = 'The request has changed. Refresh and try again.';

// Find bookings through the tutor's own listings so another tutor's requests stay private.
async function getIncomingRequests(req, res) {
    try {
        // Start with this tutor's listing IDs. Students send requests to listings, not directly to a tutor ID.
        const listings = await TutoringListing.find({ tutor: req.user.id }).select('_id');
        const requests = await SessionRequest.find({ listing: { $in: listings.map(listing => listing._id) } })
            .populate('student', 'name email')
            .populate({
                path: 'listing',
                select: 'title subject mode availableSlots',
                match: { tutor: req.user.id }
            })
            .sort({ createdAt: -1 })
            .lean();

        // Keep the schedule needed by each card without sending every available time.
        const incoming = requests.filter(request => request.listing).map(request => {
            const { availableSlots, ...listing } = request.listing;
            return {
                ...request,
                listing,
                scheduledEndAt: getBookingInterval(request)?.endsAt ?? null,
                version: request.__v ?? 0
            };
        });
        res.status(200).json({ requests: incoming });
    } catch (error) {
        res.status(500).json({ message: 'Failed to retrieve incoming requests.' });
    }
}

// How many requests are waiting for this tutor's answer (sidebar badge)
// Count only requests awaiting this tutor's decision for the navigation badge.
async function getPendingCount(req, res) {
    try {
        const listings = await TutoringListing.find({ tutor: req.user.id }).select('_id').lean();
        const pending = await SessionRequest.countDocuments({
            listing: { $in: listings.map(listing => listing._id) },
            status: 'Pending'
        });
        res.status(200).json({ pending });
    } catch (error) {
        res.status(500).json({ message: 'Failed to count pending requests.' });
    }
}

// Validate the tutor's proposed action, commit it and then coordinate calendar and refund work.
async function updateRequestStatus(req, res) {
    try {
        const { status, expectedSlotId, expectedStatus, expectedVersion } = req.body ?? {};
        if (!mongoose.isObjectIdOrHexString(req.params.id)) {
            return res.status(400).json({ message: 'Invalid request ID.' });
        }
        if (typeof status !== 'string' || !Object.hasOwn(tutorStatusEvents, status)) {
            return res.status(400).json({ message: 'Invalid target status.' });
        }
        // Require the slot, status and revision displayed when the tutor clicked the action.
        if (typeof expectedSlotId !== 'string' || !mongoose.isObjectIdOrHexString(expectedSlotId) ||
            !requestStatuses.includes(expectedStatus) ||
            !Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
            return res.status(400).json({
                message: 'Provide a valid expectedSlotId, expectedStatus and expectedVersion.'
            });
        }

        // Pass the transaction session and the tutor's original view of the booking to the update logic.
        const changeStatus = session => applyStatusChange({
            id: req.params.id, tutorId: req.user.id, status,
            expectedSlotId, expectedStatus, expectedVersion
        }, session);
        // Acceptance can conflict with another listing, so it uses the guard shared by this tutor's bookings.
        const request = status === 'Accepted'
            ? await bookingProtection.withTutorBookingTransaction(req.user.id, changeStatus)
            : await bookingProtection.withBookingTransaction(changeStatus);

        // Google runs after the transaction. A sync error should leave the saved decision intact.
        await calendarSyncService.syncBookingCalendar(request._id).catch(err => {
            console.error('Calendar sync after status update failed:', err.message);
        });

        // A rejected session that was already paid (e.g. after a reschedule) is refunded in full
        // A rejected paid booking may require a separate Stripe refund.
        const refund = status === 'Rejected' && request.price > 0
            ? await paymentService.handleBookingClosed({ sessionRequestId: request._id, reason: 'tutor_rejected' })
            : undefined;

        res.status(200).json({
            message: `Request ${status.toLowerCase()} successfully.`,
            request,
            ...(refund && refund.policy !== 'no_payment' && { refund })
        });
    } catch (error) {
        // Return expected rule failures to the browser and translate a duplicate database key into a conflict.
        if (error instanceof BookingError) {
            return res.status(error.status).json({ message: error.message });
        }
        if (error.code === 11000) {
            return res.status(409).json({ message: 'This slot is already booked.' });
        }
        res.status(500).json({ message: 'Failed to update request status.' });
    }
}

// Compare the saved request with the tutor's screen before applying a permitted transition.
async function applyStatusChange(action, session) {
    const { id, tutorId, status, expectedSlotId, expectedStatus, expectedVersion } = action;
    // Load the booking and its owner in the transaction before deciding whether this tutor may act.
    const request = await SessionRequest.findById(id).session(session)
        .populate({ path: 'listing', options: { session } }).lean();

    if (!request || !request.listing) {
        throw new BookingError(404, 'Session request not found.');
    }
    if (String(request.listing.tutor) !== tutorId) {
        throw new BookingError(403, 'You are not authorized.');
    }
    // Reject stale decisions, including a student moving a still-pending request to another slot.
    if (String(request.slotId) !== expectedSlotId.toLowerCase() ||
        request.status !== expectedStatus || (request.__v ?? 0) !== expectedVersion) {
        throw new BookingError(409, staleMessage);
    }

    // Only a pending request can be accepted or rejected. Completion requires previous acceptance.
    const validTransition =
        (request.status === 'Pending' && ['Accepted', 'Rejected'].includes(status)) ||
        (request.status === 'Accepted' && status === 'Completed');
    if (!validTransition) {
        throw new BookingError(400, 'Invalid status change.');
    }

    // A damaged schedule can still be rejected, but approving or completing it requires reliable times.
    const interval = getBookingInterval(request);
    if (status !== 'Rejected' && !interval) {
        throw new BookingError(409, 'The original time slot is missing or its schedule is invalid or has changed.');
    }
    // Completion requires the end time to have passed and any required payment to be confirmed.
    if (status === 'Completed' && interval.endsAt.getTime() > Date.now()) {
        throw new BookingError(409, 'This session cannot be completed before its scheduled end time.');
    }
    if (status === 'Completed' && !await paymentService.isPaidOrFree(request, session)) {
        throw new BookingError(409, 'The student has not paid for this session yet.');
    }
    // Confirm the original listing still offers the same time before checking the tutor's other bookings.
    if (status === 'Accepted') {
        if (!request.listing.isActive) {
            throw new BookingError(409, 'This listing is no longer active.');
        }
        const originalSlot = getOriginalSlot(request);
        if (!originalSlot || originalSlot.endsAt.getTime() !== interval.endsAt.getTime()) {
            throw new BookingError(409, 'The original time slot is missing or its schedule is invalid or has changed.');
        }
        assertFutureStart(interval);
        await bookingProtection.assertTutorAvailability(tutorId, request, interval, session);
        assertFutureStart(interval);
    }

    const changes = { status };
    if (status !== 'Rejected') {
        changes.scheduledEndAt = interval.endsAt;
    }
    // Match the original revision in the write itself so a conflicting decision cannot be overwritten.
    const updatedRequest = await SessionRequest.findOneAndUpdate(
        {
            _id: request._id,
            listing: request.listing._id,
            status: expectedStatus,
            slotId: request.slotId,
            __v: request.__v ?? { $exists: false }
        },
        { $set: changes, $inc: { __v: 1 } },
        { returnDocument: 'after', runValidators: true, session }
    ).lean();

    if (!updatedRequest) {
        throw new BookingError(409, staleMessage);
    }
    // Persist the student's alert with the status change. A failed alert cancels the transaction.
    await notificationService.notifyBookingEvent({
        requestId: request._id,
        type: tutorStatusEvents[status]
    }, session);
    return {
        ...updatedRequest,
        scheduledEndAt: interval?.endsAt ?? null,
        version: updatedRequest.__v
    };
}

// Reject an acceptance if the session has already started while the tutor was deciding.
function assertFutureStart(interval) {
    if (interval.startsAt.getTime() <= Date.now()) {
        throw new BookingError(409, 'This request has expired because its start time has been reached.');
    }
}

module.exports = { getIncomingRequests, getPendingCount, updateRequestStatus };
