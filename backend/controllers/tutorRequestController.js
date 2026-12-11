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

async function getIncomingRequests(req, res) {
    try {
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

async function updateRequestStatus(req, res) {
    try {
        const { status, expectedSlotId, expectedStatus, expectedVersion } = req.body ?? {};
        if (!mongoose.isObjectIdOrHexString(req.params.id)) {
            return res.status(400).json({ message: 'Invalid request ID.' });
        }
        if (typeof status !== 'string' || !Object.hasOwn(tutorStatusEvents, status)) {
            return res.status(400).json({ message: 'Invalid target status.' });
        }
        if (typeof expectedSlotId !== 'string' || !mongoose.isObjectIdOrHexString(expectedSlotId) ||
            !requestStatuses.includes(expectedStatus) ||
            !Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
            return res.status(400).json({
                message: 'Provide a valid expectedSlotId, expectedStatus and expectedVersion.'
            });
        }

        const changeStatus = session => applyStatusChange({
            id: req.params.id, tutorId: req.user.id, status,
            expectedSlotId, expectedStatus, expectedVersion
        }, session);
        const request = status === 'Accepted'
            ? await bookingProtection.withTutorBookingTransaction(req.user.id, changeStatus)
            : await bookingProtection.withBookingTransaction(changeStatus);

        await calendarSyncService.syncBookingCalendar(request._id).catch(err => {
            console.error('Calendar sync after status update failed:', err.message);
        });

        // A rejected session that was already paid (e.g. after a reschedule) is refunded in full
        const refund = status === 'Rejected' && request.price > 0
            ? await paymentService.handleBookingClosed({ sessionRequestId: request._id, reason: 'tutor_rejected' })
            : undefined;

        res.status(200).json({
            message: `Request ${status.toLowerCase()} successfully.`,
            request,
            ...(refund && refund.policy !== 'no_payment' && { refund })
        });
    } catch (error) {
        if (error instanceof BookingError) {
            return res.status(error.status).json({ message: error.message });
        }
        if (error.code === 11000) {
            return res.status(409).json({ message: 'This slot is already booked.' });
        }
        res.status(500).json({ message: 'Failed to update request status.' });
    }
}

async function applyStatusChange(action, session) {
    const { id, tutorId, status, expectedSlotId, expectedStatus, expectedVersion } = action;
    const request = await SessionRequest.findById(id).session(session)
        .populate({ path: 'listing', options: { session } }).lean();

    if (!request || !request.listing) {
        throw new BookingError(404, 'Session request not found.');
    }
    if (String(request.listing.tutor) !== tutorId) {
        throw new BookingError(403, 'You are not authorized.');
    }
    if (String(request.slotId) !== expectedSlotId.toLowerCase() ||
        request.status !== expectedStatus || (request.__v ?? 0) !== expectedVersion) {
        throw new BookingError(409, staleMessage);
    }

    const validTransition =
        (request.status === 'Pending' && ['Accepted', 'Rejected'].includes(status)) ||
        (request.status === 'Accepted' && status === 'Completed');
    if (!validTransition) {
        throw new BookingError(400, 'Invalid status change.');
    }

    const interval = getBookingInterval(request);
    if (status !== 'Rejected' && !interval) {
        throw new BookingError(409, 'The original time slot is missing or its schedule is invalid or has changed.');
    }
    if (status === 'Completed' && interval.endsAt.getTime() > Date.now()) {
        throw new BookingError(409, 'This session cannot be completed before its scheduled end time.');
    }
    if (status === 'Completed' && !await paymentService.isPaidOrFree(request, session)) {
        throw new BookingError(409, 'The student has not paid for this session yet.');
    }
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

function assertFutureStart(interval) {
    if (interval.startsAt.getTime() <= Date.now()) {
        throw new BookingError(409, 'This request has expired because its start time has been reached.');
    }
}

module.exports = { getIncomingRequests, getPendingCount, updateRequestStatus };
