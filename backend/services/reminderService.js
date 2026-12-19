const SessionRequest = require('../models/SessionRequest');
const TutoringListing = require('../models/TutoringListing');
const { Notification, eventTypes } = require('../models/Notification');
const bookingProtection = require('./bookingProtection');
const notificationService = require('./notificationService');

const ONE_HOUR_MS = 60 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * ONE_HOUR_MS;

// Choose the one-hour or day-ahead reminder from the time left before the session.
function getReminderWindowKey(scheduledAt, now = new Date()) {
    if (!(scheduledAt instanceof Date) || !Number.isFinite(scheduledAt.getTime())) {
        return null;
    }
    const deltaMs = scheduledAt.getTime() - now.getTime();
    if (deltaMs <= 0 || deltaMs > TWENTY_FOUR_HOURS_MS) {
        return null;
    }
    return deltaMs <= ONE_HOUR_MS ? '1h' : '24h';
}

// Identify a reminder by booking revision, recipient, start time and window so retries can reuse it.
function buildReminderEventKey(requestId, version, recipientId, scheduledAt, reminderKey) {
    return [
        String(requestId),
        eventTypes.REMINDER,
        version,
        String(recipientId),
        scheduledAt.getTime(),
        reminderKey
    ].join(':');
}

// Recheck the schedule under the tutor guard before notifying both participants.
async function deliverReminderForBooking(candidate) {
    const reminderKey = getReminderWindowKey(candidate.scheduledAt, new Date());
    if (!reminderKey) {
        return { sent: false, reason: 'outside-window' };
    }

    const tutorId = candidate.listing?.tutor;
    if (!tutorId || !candidate.student) {
        return { sent: false, reason: 'missing-participants' };
    }

    // Remember the version and scheduled start so a later reschedule invalidates this reminder.
    const expectedVersion = candidate.__v ?? 0;
    const expectedStartMs = candidate.scheduledAt.getTime();
    const studentKey = buildReminderEventKey(
        candidate._id,
        expectedVersion,
        candidate.student,
        candidate.scheduledAt,
        reminderKey
    );
    const tutorKey = buildReminderEventKey(
        candidate._id,
        expectedVersion,
        tutorId,
        candidate.scheduledAt,
        reminderKey
    );

    // Skip a repeated sweep if both recipients already received this reminder.
    const existingCount = await Notification.countDocuments({
        eventKey: { $in: [studentKey, tutorKey] }
    });
    if (existingCount >= 2) {
        return { sent: false, reason: 'already-sent' };
    }

    // Read again under the same tutor guard that coordinates competing booking updates.
    return bookingProtection.withTutorBookingTransaction(tutorId, async session => {
        const current = await SessionRequest.findById(candidate._id)
            .select('_id listing student status scheduledAt __v')
            .session(session)
            .lean();
        if (!current) {
            return { sent: false, reason: 'missing-booking' };
        }

        const currentListing = await TutoringListing.findById(current.listing)
            .select('_id tutor')
            .session(session)
            .lean();
        if (!currentListing || String(currentListing.tutor) !== String(tutorId)) {
            return { sent: false, reason: 'tutor-changed' };
        }

        // Do not send a reminder for a cancelled, moved or otherwise changed session.
        if (
            current.status !== 'Accepted' ||
            (current.__v ?? 0) !== expectedVersion ||
            !(current.scheduledAt instanceof Date) ||
            current.scheduledAt.getTime() !== expectedStartMs
        ) {
            return { sent: false, reason: 'booking-changed' };
        }

        // Time can cross the one-hour boundary while the database work is running.
        const currentKey = getReminderWindowKey(current.scheduledAt, new Date());
        if (currentKey !== reminderKey) {
            return { sent: false, reason: 'window-changed' };
        }

        // Write both alerts in one transaction so either both participants are notified or neither is.
        await notificationService.notifyBookingEvent(
            {
                requestId: current._id,
                type: eventTypes.REMINDER,
                audience: 'student',
                reminderKey
            },
            session
        );
        await notificationService.notifyBookingEvent(
            {
                requestId: current._id,
                type: eventTypes.REMINDER,
                audience: 'tutor',
                reminderKey
            },
            session
        );

        return { sent: true, reminderKey, requestId: String(current._id) };
    });
}

// Find accepted bookings in the next day and handle a failure without skipping the remaining bookings.
async function processUpcomingReminders(now = new Date()) {
    const horizon = new Date(now.getTime() + TWENTY_FOUR_HOURS_MS);
    const candidates = await SessionRequest.find({
        status: 'Accepted',
        scheduledAt: { $gt: now, $lte: horizon }
    })
        .select('_id listing student status scheduledAt __v')
        .populate({ path: 'listing', select: 'tutor' })
        .lean();

    const results = [];
    for (const candidate of candidates) {
        try {
            const result = await deliverReminderForBooking(candidate);
            results.push(result);
        } catch (error) {
            console.error('Reminder delivery failed for booking:', String(candidate._id), error.message);
            results.push({ sent: false, reason: 'error', requestId: String(candidate._id) });
        }
    }
    return results;
}

// Schedule the first check and later repeats, returning a cleanup function for server shutdown.
function startReminderScheduler({ intervalMs = 60_000, initialDelayMs = 30_000 } = {}) {
    let running = false;
    let stopped = false;

    // Skip overlapping runs in this process and release the running flag even if delivery fails.
    const runSweep = async () => {
        if (stopped || running) return;
        running = true;
        try {
            await processUpcomingReminders();
        } catch (error) {
            console.error('Reminder scheduler sweep failed:', error.message);
        } finally {
            running = false;
        }
    };

    // Use a short initial delay followed by regular checks while the server is running.
    const initialTimer = setTimeout(runSweep, initialDelayMs);
    initialTimer.unref();

    const intervalTimer = setInterval(runSweep, intervalMs);
    intervalTimer.unref();

    // Stop both timers when the HTTP server closes, including at the end of a test.
    return () => {
        stopped = true;
        clearTimeout(initialTimer);
        clearInterval(intervalTimer);
    };
}

module.exports = {
    buildReminderEventKey,
    deliverReminderForBooking,
    getReminderWindowKey,
    processUpcomingReminders,
    startReminderScheduler
};
