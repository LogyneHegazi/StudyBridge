// Exercise inbox queries and booking alerts with controlled users, event keys and transaction state.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { randomBytes } = require('node:crypto');
const { Notification, eventTypes } = require('../models/Notification');
const SessionRequest = require('../models/SessionRequest');
const User = require('../models/User');
const { notifyBookingEvent } = require('../services/notificationService');
const { listNotifications, unreadCount, markRead, markAllRead } = require('../controllers/notificationController');
const notificationRoutes = require('../routes/notificationRoutes');

// Supply a sample ID for the record or lookup used by this test.
const id = () => new mongoose.Types.ObjectId();
const tutor = id();
const student = id();
const bookingId = id();
const notificationId = id();
// Simulate whether the notification service has an active transaction.
const session = { inTransaction: () => true };
const scheduledAt = new Date('2027-01-01T12:00:00Z');

// Collect the controller's response so assertions can inspect it without a web server.
function response() {
    return {
        status(code) { this.code = code; return this; },
        json(body) { this.body = body; return this; }
    };
}

// Imitate the Mongoose query methods the controller calls before reading its result.
function query(result) {
    return {
        select() { return this; },
        sort() { return this; },
        // Let the controller apply its page size while keeping this simulated query chainable.
        limit() { return this; },
        session() { return this; },
        populate() { return this; },
        lean: async () => result
    };
}

// Replace database reads and writes so the test can inspect the notification logic.
function mockService(t, status) {
    const booking = { _id: bookingId, student, listing: { tutor, title: 'Algebra' }, status, scheduledAt, __v: 2 };
    const read = t.mock.method(SessionRequest, 'findById', () => query(booking));
    const exists = t.mock.method(User, 'exists', () => ({
        async session(value) { assert.equal(value, session); return { _id: student }; }
    }));
    const writes = new Map();
    // Capture the filter and update that would be written in the transaction.
    const save = t.mock.method(Notification, 'updateOne', async (filter, update, options) => {
        assert.equal(options.session, session);
        assert.equal(options.upsert, true);
        if (!writes.has(filter.eventKey)) writes.set(filter.eventKey, update.$setOnInsert);
    });
    return { booking, exists, read, save, writes };
}

// Exercise Mongoose validation before any notification reaches a database.
test('notification schema validates references, event type and revision and declares unique and recipient indexes', async () => {
    const invalid = new Notification({ type: 'UNKNOWN', requestVersion: 0.5 });
    // Inspect field-level validation errors rather than depending on a single error message.
    await assert.rejects(invalid.validate(), error => {
        assert.deepEqual(Object.keys(error.errors).sort(),
            ['eventKey', 'message', 'recipient', 'requestVersion', 'sessionRequest', 'title', 'type']);
        return true;
    });
    const valid = new Notification({
        recipient: student, sessionRequest: bookingId, type: eventTypes.ACCEPTED,
        title: 'Accepted', message: 'Algebra', requestVersion: 0, eventKey: 'event'
    });
    await valid.validate();
    assert.equal(valid.readAt, null);
    assert.ok(valid.createdAt instanceof Date);
    const indexes = Notification.schema.indexes();
    assert.ok(indexes.some(([keys, options]) => keys.eventKey === 1 && options.unique));
    assert.ok(indexes.some(([keys]) => keys.recipient === 1 && keys.createdAt === -1 && keys._id === -1));
    assert.ok(indexes.some(([keys]) => keys.recipient === 1 && keys.readAt === 1));
});

for (const [type, status, recipient] of [
    [eventTypes.REQUESTED, 'Pending', tutor],
    [eventTypes.ACCEPTED, 'Accepted', student],
    [eventTypes.REJECTED, 'Rejected', student],
    [eventTypes.COMPLETED, 'Completed', student],
    [eventTypes.RESCHEDULED, 'Pending', tutor],
    [eventTypes.CANCELLED, 'Cancelled', tutor],
    [eventTypes.REMINDER, 'Accepted', student]
]) {
    // Check each event against the booking participants so a caller cannot choose an unrelated recipient.
    test(`${type} reads the booking and derives its recipient from stored relationships`, async t => {
        const { read, save, exists, writes } = mockService(t, status);
        await notifyBookingEvent({ requestId: bookingId, type, audience: 'student', reminderKey: '24h' }, session);
        assert.equal(read.mock.calls[0].arguments[0], bookingId);
        assert.deepEqual(exists.mock.calls[0].arguments[0], { _id: recipient });
        assert.equal(save.mock.calls.length, 1);
        const [notification] = writes.values();
        assert.equal(notification.recipient, recipient);
        assert.equal(notification.sessionRequest, bookingId);
        assert.equal(notification.requestVersion, 2);
        assert.match(notification.message, /Algebra.*UTC/);
        if (type === eventTypes.COMPLETED) assert.match(notification.message, /submit a review/);
    });
}

// Compare keys for a retry and a later revision to tell duplicate delivery from a new event.
test('retry uses the same event key, while a new reschedule revision uses a distinct key', async t => {
    const { booking, writes, save } = mockService(t, 'Pending');
    const event = { requestId: bookingId, type: eventTypes.RESCHEDULED };
    await notifyBookingEvent(event, session);
    await notifyBookingEvent(event, session);
    assert.deepEqual(save.mock.calls[0].arguments[0], save.mock.calls[1].arguments[0]);
    assert.equal(writes.size, 1);
    booking.__v++;
    await notifyBookingEvent(event, session);
    assert.equal(writes.size, 2);
});

// A rejection can still inform the student when the old date is unusable.
test('historical rejections without a valid start keep their recipient and stable event key', async t => {
    const { booking, writes } = mockService(t, 'Rejected');
    const event = { requestId: bookingId, type: eventTypes.REJECTED };
    delete booking.scheduledAt;
    await notifyBookingEvent(event, session);
    booking.scheduledAt = 'damaged historical date';
    await notifyBookingEvent(event, session);
    assert.equal(writes.size, 1);
    const [notification] = writes.values();
    assert.equal(notification.recipient, student);
    assert.equal(notification.message, 'Your tutor rejected: Algebra. The scheduled time is unavailable.');
});

// Exercise events that need a reliable schedule before notifying either participant.
test('acceptance, completion and reminders still require a valid saved start', async t => {
    const { booking, writes } = mockService(t, 'Accepted');
    booking.scheduledAt = new Date(NaN);
    for (const [type, status] of [
        [eventTypes.ACCEPTED, 'Accepted'], [eventTypes.COMPLETED, 'Completed'], [eventTypes.REMINDER, 'Accepted']
    ]) {
        booking.status = status;
        await assert.rejects(
            notifyBookingEvent({ requestId: bookingId, type, audience: 'student', reminderKey: '24h' }, session),
            /booking information/
        );
    }
    assert.equal(writes.size, 0);
});

// Vary the recipient and reminder window to ensure legitimate alerts have distinct keys.
test('reminders distinguish recipient, lead time and scheduled occurrence', async t => {
    const { booking, writes } = mockService(t, 'Accepted');
    const event = { requestId: bookingId, type: eventTypes.REMINDER, reminderKey: '24h', audience: 'student' };
    await notifyBookingEvent(event, session);
    await notifyBookingEvent({ ...event, audience: 'tutor' }, session);
    await notifyBookingEvent({ ...event, reminderKey: '1h' }, session);
    booking.scheduledAt = new Date('2027-01-02T12:00:00Z');
    await notifyBookingEvent(event, session);
    assert.equal(writes.size, 4);
});

// Reject incomplete event information before a notification can be written.
test('invalid, missing or unauthorized notification relationships produce no notification writes', async t => {
    const { booking, writes, exists } = mockService(t, 'Pending');
    const event = { requestId: bookingId, type: eventTypes.REQUESTED };
    await assert.rejects(notifyBookingEvent(event), /active transaction/);
    await assert.rejects(notifyBookingEvent({ ...event, type: 'UNKNOWN' }, session), /Invalid/);
    await assert.rejects(notifyBookingEvent({ ...event, type: eventTypes.REMINDER }, session), /Invalid reminder/);
    await assert.rejects(notifyBookingEvent({ ...event, type: eventTypes.ACCEPTED }, session), /unavailable/);
    exists.mock.mockImplementation(() => ({ session: async () => null }));
    await assert.rejects(notifyBookingEvent(event, session), /recipient is unavailable/);
    booking.listing = null;
    await assert.rejects(notifyBookingEvent(event, session), /booking information/);
    assert.equal(writes.size, 0);
});

// Simulate an extra result to test pagination without exposing another user's inbox.
test('list uses recipient scope, stable newest-first sort, bounded lookahead and cursor', async t => {
    const anchor = { _id: notificationId, createdAt: scheduledAt };
    const first = { _id: id() };
    const second = { _id: id() };
    const rows = query([first, second]);
    const sort = t.mock.method(rows, 'sort');
    const limit = t.mock.method(rows, 'limit');
    const select = t.mock.method(rows, 'select');
    const anchorRead = t.mock.method(Notification, 'findOne', () => query(anchor));
    const find = t.mock.method(Notification, 'find', () => rows);
    const res = response();
    await listNotifications({ query: { before: String(notificationId), limit: '1' }, user: { id: student } }, res);
    assert.equal(res.code, 200);
    assert.deepEqual(res.body, { notifications: [first], nextCursor: first._id });
    assert.deepEqual(anchorRead.mock.calls[0].arguments[0], { recipient: student, _id: String(notificationId) });
    assert.deepEqual(find.mock.calls[0].arguments[0], {
        recipient: student, $or: [{ createdAt: { $lt: scheduledAt } }, { createdAt: scheduledAt, _id: { $lt: notificationId } }]
    });
    assert.deepEqual(sort.mock.calls[0].arguments[0], { createdAt: -1, _id: -1 });
    assert.equal(limit.mock.calls[0].arguments[0], 2);
    assert.equal(select.mock.calls[0].arguments[0], '-eventKey -recipient');
});

// Confirm bad query parameters are rejected before any database read.
test('invalid list limits and IDs produce 400 and an inaccessible cursor produces 404', async t => {
    t.mock.method(Notification, 'findOne', () => query(null));
    for (const queryParams of [{ limit: '51' }, { limit: ['2'] }, { before: 'bad' }]) {
        const res = response();
        await listNotifications({ query: queryParams, user: { id: student } }, res);
        assert.equal(res.code, 400);
    }
    const res = response();
    await listNotifications({ query: { before: String(notificationId) }, user: { id: student } }, res);
    assert.equal(res.code, 404);
});

// Compare both operations against the same current-user and unread conditions.
test('unread count and bulk mark use recipient scope and only unread records', async t => {
    const count = t.mock.method(Notification, 'countDocuments', async () => 3);
    const update = t.mock.method(Notification, 'updateMany', async () => ({ modifiedCount: 3 }));
    const req = { user: { id: student } };
    const res = response();
    await unreadCount(req, res);
    assert.deepEqual(res.body, { unreadCount: 3 });
    await markAllRead(req, res);
    assert.deepEqual(res.body, { updatedCount: 3 });
    assert.deepEqual(count.mock.calls[0].arguments[0], { recipient: student, readAt: null });
    const [filter, change] = update.mock.calls[0].arguments;
    assert.deepEqual(filter, { recipient: student, readAt: null });
    assert.ok(change.$set.readAt instanceof Date);
});

// Call the read action twice so the original timestamp must survive the second call.
test('individual mark-read is idempotent, preserves creation time and hides other recipients', async t => {
    const notification = { _id: notificationId, readAt: scheduledAt };
    let owned = true;
    let unread = true;
    // Capture the attempted update to distinguish an unread record from an already-read one.
    const update = t.mock.method(Notification, 'findOneAndUpdate', () => {
        const result = owned && unread ? notification : null;
        unread = false;
        return query(result);
    });
    t.mock.method(Notification, 'findOne', () => query(owned ? notification : null));
    const req = { params: { id: String(notificationId) }, user: { id: student } };
    const res = response();
    for (let call = 0; call < 2; call++) {
        await markRead(req, res);
        assert.equal(res.code, 200);
        assert.deepEqual(res.body, { notification });
    }
    const [filter, changes] = update.mock.calls[0].arguments;
    assert.deepEqual(filter, { _id: String(notificationId), recipient: student, readAt: null });
    assert.deepEqual(Object.keys(changes.$set), ['readAt']);
    owned = false;
    await markRead(req, res);
    assert.equal(res.code, 404);
    await markRead({ ...req, params: { id: 'bad' } }, res);
    assert.equal(res.code, 400);
});

// Simulate a failing query and inspect what information reaches the client.
test('notification database errors are returned without internal details', async t => {
    t.mock.method(Notification, 'countDocuments', async () => { throw new Error('private detail'); });
    const res = response();
    await unreadCount({ user: { id: student } }, res);
    assert.equal(res.code, 500);
    assert.deepEqual(res.body, { message: 'Failed to count unread notifications.' });
});

// Exercise the router with invalid credentials rather than calling its controller directly.
test('notification routes reject missing, invalid and invalid-identity JWTs before accessing the database', async t => {
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = randomBytes(32).toString('hex');
    // Restore the original authentication settings when this test ends.
    t.after(() => {
        if (previousSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = previousSecret;
    });
    const count = t.mock.method(Notification, 'countDocuments', async () => 0);
    const invalidIdentity = jwt.sign({ id: 'invalid' }, process.env.JWT_SECRET);
    for (const authorization of [undefined, 'Bearer invalid', `Bearer ${invalidIdentity}`]) {
        // Wait for the router to finish its response before asserting the status.
        const result = await new Promise((resolve, reject) => {
            const req = { url: '/unread-count', method: 'GET', headers: { authorization } };
            const res = response();
            res.json = body => resolve({ code: res.code, body });
            notificationRoutes.handle(req, res, error => reject(error ?? new Error('Route was not matched.')));
        });
        assert.equal(result.code, 401);
    }
    assert.equal(count.mock.calls.length, 0);
});
