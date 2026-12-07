const mongoose = require('mongoose');
const TutorBookingGuard = require('../models/TutorBookingGuard');
const TutoringListing = require('../models/TutoringListing');
const SessionRequest = require('../models/SessionRequest');

const reservingStatuses = ['Pending', 'Accepted', 'Completed'];
const overlapStatuses = ['Accepted', 'Completed'];

class BookingError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

async function withTutorBookingTransaction(tutorId, operation) {
    try {
        // Initialize outside the transaction so first use cannot race two transactional upserts.
        try {
            await TutorBookingGuard.updateOne(
                { _id: tutorId },
                { $setOnInsert: { revision: 0 } },
                { upsert: true, writeConcern: { w: 'majority' } }
            );
        } catch (error) {
            // Another initializer can win the unique _id insert.
            if (error.code !== 11000) {
                throw error;
            }
        }

        return await withBookingTransaction(async session => {
            // This must be the first operation in every attempt. A write conflict causes
            // the driver to retry the transaction with a fresh snapshot.
            const guard = await TutorBookingGuard.updateOne(
                { _id: tutorId },
                { $inc: { revision: 1 } },
                { session }
            );
            if (guard.matchedCount !== 1) {
                throw new BookingError(503, 'Booking approvals are temporarily unavailable. Refresh and try again.');
            }
            return operation(session);
        });
    } catch (error) {
        throw translateTransactionError(error);
    }
}

async function withBookingTransaction(operation) {
    try {
        return await mongoose.connection.transaction(operation, {
            readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }
        });
    } catch (error) {
        throw translateTransactionError(error);
    }
}

function translateTransactionError(error) {
    if (error.code === 20 || error.code === 112 || error.code === 263 ||
        error.hasErrorLabel?.('TransientTransactionError') ||
        error.hasErrorLabel?.('UnknownTransactionCommitResult') ||
        ['MongoServerSelectionError', 'MongoNetworkError', 'MongoNotConnectedError',
            'MongoOperationTimeoutError', 'MongoNetworkTimeoutError'].includes(error.name)) {
        return new BookingError(503, 'Booking updates are temporarily unavailable or could not be confirmed. Refresh and try again.');
    }
    return error;
}

function isValidInterval(startsAt, endsAt) {
    return startsAt instanceof Date && endsAt instanceof Date && endsAt > startsAt;
}

function getOriginalSlot(request) {
    const slots = request.listing?.availableSlots;
    if (!Array.isArray(slots)) {
        return null;
    }
    const slot = slots.find(candidate =>
        candidate?._id && String(candidate._id) === String(request.slotId)
    );
    if (!slot || !isValidInterval(slot.startsAt, slot.endsAt) ||
        !(request.scheduledAt instanceof Date) ||
        slot.startsAt.getTime() !== request.scheduledAt.getTime()) {
        return null;
    }
    return slot;
}

function getBookingInterval(request) {
    if (request.scheduledEndAt != null) {
        return isValidInterval(request.scheduledAt, request.scheduledEndAt)
            ? { startsAt: request.scheduledAt, endsAt: request.scheduledEndAt }
            : null;
    }
    return getOriginalSlot(request);
}

function findExactSlotReservation({ listingId, slotId, excludeRequestId }, session) {
    return SessionRequest.exists({
        ...(excludeRequestId ? { _id: { $ne: excludeRequestId } } : {}),
        listing: listingId,
        slotId,
        status: { $in: reservingStatuses }
    }).session(session);
}

async function assertTutorAvailability(tutorId, request, interval, session) {
    const exactReservation = await findExactSlotReservation({
        listingId: request.listing._id,
        slotId: request.slotId,
        excludeRequestId: request._id
    }, session);
    if (exactReservation) {
        throw new BookingError(409, 'This slot is already booked.');
    }

    const listings = await TutoringListing.find({ tutor: tutorId }).select('_id').session(session);
    const bookings = await SessionRequest.find({
        _id: { $ne: request._id },
        listing: { $in: listings.map(listing => listing._id) },
        status: { $in: overlapStatuses },
        // A valid start at or after the candidate end cannot overlap.
        // Include missing or malformed historical starts so they fail closed.
        $nor: [{ scheduledAt: { $gte: interval.endsAt } }]
    }).session(session).populate({
        path: 'listing',
        select: 'availableSlots',
        options: { session }
    }).lean();

    for (const booking of bookings) {
        const booked = getBookingInterval(booking);
        if (!booked) {
            throw new BookingError(409, 'The schedule of an existing booking could not be verified.');
        }
        if (interval.startsAt < booked.endsAt && interval.endsAt > booked.startsAt) {
            throw new BookingError(409, 'This time conflicts with another booking.');
        }
    }
}

module.exports = {
    BookingError,
    assertTutorAvailability,
    findExactSlotReservation,
    getBookingInterval,
    getOriginalSlot,
    isValidInterval,
    withBookingTransaction,
    withTutorBookingTransaction
};
