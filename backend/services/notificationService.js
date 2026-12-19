const mongoose = require('mongoose');
const { Notification, eventTypes } = require('../models/Notification');
const SessionRequest = require('../models/SessionRequest');
const User = require('../models/User');

// Each booking event defines the wording and who should receive it.
const events = {
    [eventTypes.REQUESTED]: ['Pending', 'tutor', 'New tutoring request', 'A student requested'],
    [eventTypes.ACCEPTED]: ['Accepted', 'student', 'Tutoring request accepted', 'Your tutor accepted'],
    [eventTypes.REJECTED]: ['Rejected', 'student', 'Tutoring request rejected', 'Your tutor rejected'],
    [eventTypes.COMPLETED]: ['Completed', 'student', 'Tutoring session completed', 'Your tutor marked this session as completed'],
    [eventTypes.RESCHEDULED]: ['Pending', 'tutor', 'Tutoring session rescheduled', 'A student rescheduled'],
    [eventTypes.CANCELLED]: ['Cancelled', 'tutor', 'Tutoring session cancelled', 'A student cancelled'],
    [eventTypes.REMINDER]: ['Accepted', null, 'Upcoming tutoring session', 'You have an upcoming session']
};

const utcTime = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC'
});

// Describe the booking change and save the alert in the caller's database transaction.
async function notifyBookingEvent({ requestId, type, audience, reminderKey }, session) {
    // Require an active transaction so a failed notification cannot leave a half-finished booking update.
    if (!session?.inTransaction()) {
        throw new Error('Booking notifications require an active transaction.');
    }
    if (!Object.hasOwn(events, type) || !mongoose.isObjectIdOrHexString(requestId)) {
        throw new Error('Invalid booking notification event.');
    }
    const isReminder = type === eventTypes.REMINDER;
    if (isReminder && (!['tutor', 'student'].includes(audience) ||
        typeof reminderKey !== 'string' || !/^[a-z0-9-]{1,40}$/.test(reminderKey))) {
        throw new Error('Invalid reminder audience or occurrence key.');
    }

    const [status, defaultAudience, title, introduction] = events[type];
    // Read the booking in the caller's session to see the new status before it commits.
    const booking = await SessionRequest.findById(requestId)
        .select('listing student status scheduledAt __v').session(session)
        .populate({ path: 'listing', select: 'title tutor', options: { session } }).lean();

    if (!booking?.listing || !mongoose.isObjectIdOrHexString(booking.student) ||
        !mongoose.isObjectIdOrHexString(booking.listing.tutor) || booking.status !== status) {
        throw new Error('The booking information required for a notification is unavailable.');
    }
    const hasScheduledTime = booking.scheduledAt instanceof Date &&
        Number.isFinite(booking.scheduledAt.getTime());
    if (!hasScheduledTime && type !== eventTypes.REJECTED) {
        throw new Error('The booking information required for a notification is unavailable.');
    }
    const recipient = (defaultAudience ?? audience) === 'tutor' ? booking.listing.tutor : booking.student;
    // Validate the intended recipient in this transaction before saving the alert.
    if (!await User.exists({ _id: recipient }).session(session)) {
        throw new Error('The booking notification recipient is unavailable.');
    }

    const requestVersion = booking.__v ?? 0;
    // Distinguish later changes to the same booking while giving retries of one change the same key.
    const eventKey = [String(booking._id), type, requestVersion, String(recipient)];
    if (isReminder) {
        eventKey.push(booking.scheduledAt.getTime(), reminderKey);
    }
    const key = eventKey.join(':');
    const topic = booking.listing.title?.trim().slice(0, 120) || 'Tutoring session';
    const review = type === eventTypes.COMPLETED ? ' You can now submit a review.' : '';
    const schedule = hasScheduledTime ? ` (${utcTime.format(booking.scheduledAt)} UTC)` : '';
    const followUp = hasScheduledTime ? review : ' The scheduled time is unavailable.';
    const message = `${introduction}: ${topic}${schedule}.${followUp}`;

    // A retry or repeat delivery of the same event leaves the original record and read state intact.
    await Notification.updateOne({ eventKey: key }, {
        $setOnInsert: {
            recipient, sessionRequest: booking._id, type, title, message,
            requestVersion, eventKey: key
        }
    }, { session, upsert: true, runValidators: true });
}

// Chat messages are not part of the booking transaction. At most one unread
// "new message" notification is kept per recipient and conversation, so a
// long chat does not flood the list.
// Build a preview for the other participant. This runs separately from saving the message.
async function notifyNewMessage({ conversation, senderId, content }) {
    const sender = String(senderId);
    const recipient = String(conversation.student) === sender ? conversation.tutor : conversation.student;
    if (String(recipient) === sender) return null;

    // Load independent display details together to avoid waiting for two database round trips.
    const [user, booking] = await Promise.all([
        User.findById(senderId).select('name').lean(),
        SessionRequest.findById(conversation.sessionRequest).select('listing __v').populate('listing', 'title').lean()
    ]);
    if (!user || !booking) return null;

    const topic = booking.listing?.title?.trim().slice(0, 120) || 'a tutoring session';
    const preview = String(content).trim().replace(/\s+/g, ' ');
    const snippet = preview.length > 80 ? `${preview.slice(0, 77)}...` : preview;

    // Delete and insert are separate operations. Concurrent sends can leave more than one unread alert.
    await Notification.deleteMany({
        recipient, sessionRequest: booking._id, type: eventTypes.MESSAGE, readAt: null
    });
    return Notification.create({
        recipient,
        sessionRequest: booking._id,
        type: eventTypes.MESSAGE,
        title: `New message from ${user.name}`,
        message: `About ${topic}: "${snippet}"`,
        requestVersion: booking.__v ?? 0,
        eventKey: `${booking._id}:${eventTypes.MESSAGE}:${recipient}:${new mongoose.Types.ObjectId()}`
    });
}

// Opening the chat counts as reading its message notifications.
// Clear outstanding chat alerts for just this recipient and booking.
function markMessageNotificationsRead(userId, sessionRequestId) {
    return Notification.updateMany(
        { recipient: userId, sessionRequest: sessionRequestId, type: eventTypes.MESSAGE, readAt: null },
        { $set: { readAt: new Date() } }
    );
}

module.exports = { notifyBookingEvent, notifyNewMessage, markMessageNotificationsRead };
