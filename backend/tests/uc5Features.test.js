// Supply predictable database and calendar results for student booking, reminder and synchronization tests.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const SessionRequest = require('../models/SessionRequest');
const TutoringListing = require('../models/TutoringListing');
const User = require('../models/User');
const { Notification, eventTypes } = require('../models/Notification');
const bookingProtection = require('../services/bookingProtection');
const notificationService = require('../services/notificationService');
const reminderService = require('../services/reminderService');
const calendarSyncService = require('../services/calendarSyncService');
const {
    getMySessions,
    rescheduleSessionRequest,
    cancelSessionRequest
} = require('../controllers/sessionRequestController');
const { syncSessionToCalendar } = require('../controllers/calendarController');

// Create a sample MongoDB ID without inserting any data.
const oid = () => new mongoose.Types.ObjectId();

// Provide a lightweight Express response for checking status codes and response bodies.
function makeRes() {
    return {
        status(code) {
            this.code = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
}

// Supply chainable database operations backed by predictable test data.
function makeQuery(result) {
    return {
        session() { return this; },
        populate() { return this; },
        select() { return this; },
        sort() { return this; },
        lean: async () => result,
        then(resolve, reject) {
            return Promise.resolve(result).then(resolve, reject);
        }
    };
}

// Compare the browser's revision with the saved request before applying student changes.
test('UC5 browser-observed revision validation blocks stale tabs with 409 and malformed expected fields with 400', async t => {
    const now = Date.parse('2026-12-08T12:00:00Z');
    t.mock.timers.enable({ apis: ['Date'], now });

    const studentId = oid();
    const tutorId = oid();
    const listingId = oid();
    const requestId = oid();
    const currentSlotId = oid();
    const targetSlotId = oid();

    const stored = {
        _id: requestId,
        listing: listingId,
        student: studentId,
        slotId: currentSlotId,
        status: 'Accepted',
        scheduledAt: new Date(now + 3600_000),
        scheduledEndAt: new Date(now + 5400_000),
        __v: 3
    };

    t.mock.method(SessionRequest, 'findById', () => makeQuery(stored));
    t.mock.method(TutoringListing, 'findById', () => makeQuery({ tutor: tutorId }));
    const guardSpy = t.mock.method(bookingProtection, 'withTutorBookingTransaction', async () => {
        throw new Error('Should not acquire guard on stale/invalid revision');
    });

    const badRes = makeRes();
    await rescheduleSessionRequest({
        params: { id: String(requestId) },
        user: { id: String(studentId) },
        body: {
            slotId: String(targetSlotId),
            expectedSlotId: String(currentSlotId),
            expectedStatus: 'Accepted',
            expectedVersion: -1
        }
    }, badRes);
    assert.equal(badRes.code, 400);

    const staleReschedule = makeRes();
    await rescheduleSessionRequest({
        params: { id: String(requestId) },
        user: { id: String(studentId) },
        body: {
            slotId: String(targetSlotId),
            expectedSlotId: String(currentSlotId),
            expectedStatus: 'Accepted',
            expectedVersion: 2
        }
    }, staleReschedule);
    assert.equal(staleReschedule.code, 409);

    const staleCancel = makeRes();
    await cancelSessionRequest({
        params: { id: String(requestId) },
        user: { id: String(studentId) },
        body: {
            expectedSlotId: String(currentSlotId),
            expectedStatus: 'Pending',
            expectedVersion: 3
        }
    }, staleCancel);
    assert.equal(staleCancel.code, 409);
    assert.equal(guardSpy.mock.callCount(), 0);
});

// Test the replacement schedule against other offers by the same tutor.
test('UC5 reschedule enforces tutor-wide overlap check and allows consecutive slots', async t => {
    const now = Date.parse('2026-12-08T12:00:00Z');
    t.mock.timers.enable({ apis: ['Date'], now });

    const studentId = oid();
    const tutorId = oid();
    const listingA = oid();
    const listingB = oid();
    const requestId = oid();
    const currentSlotId = oid();
    const overlapSlotId = oid();
    const consecutiveSlotId = oid();

    const currentSlot = {
        _id: currentSlotId,
        startsAt: new Date(now + 60 * 60_000),
        endsAt: new Date(now + 90 * 60_000)
    };
    const overlapSlot = {
        _id: overlapSlotId,
        startsAt: new Date(now + 130 * 60_000),
        endsAt: new Date(now + 160 * 60_000)
    };
    const consecutiveSlot = {
        _id: consecutiveSlotId,
        startsAt: new Date(now + 150 * 60_000),
        endsAt: new Date(now + 180 * 60_000)
    };
    const otherAccepted = {
        _id: oid(),
        listing: { _id: listingB, availableSlots: [] },
        slotId: oid(),
        status: 'Accepted',
        scheduledAt: new Date(now + 120 * 60_000),
        scheduledEndAt: new Date(now + 150 * 60_000)
    };

    const stored = {
        _id: requestId,
        listing: listingA,
        student: studentId,
        slotId: currentSlotId,
        status: 'Pending',
        scheduledAt: currentSlot.startsAt,
        scheduledEndAt: currentSlot.endsAt,
        __v: 1
    };

    const listingDoc = {
        _id: listingA,
        tutor: tutorId,
        isActive: true,
        availableSlots: {
            id: val => [currentSlot, overlapSlot, consecutiveSlot].find(s => String(s._id) === String(val))
        }
    };

    t.mock.method(SessionRequest, 'findById', () => makeQuery(stored));
    t.mock.method(TutoringListing, 'findById', () => makeQuery(listingDoc));
    t.mock.method(TutoringListing, 'find', () => ({
        select: () => ({ session: async () => [{ _id: listingA }, { _id: listingB }] })
    }));
    t.mock.method(SessionRequest, 'exists', () => ({ session: async () => null }));
    t.mock.method(SessionRequest, 'find', () => makeQuery([otherAccepted]));
    t.mock.method(bookingProtection, 'withTutorBookingTransaction', async (_owner, fn) => fn({}));
    t.mock.method(notificationService, 'notifyBookingEvent', async () => {});
    // Capture the update condition to ensure the move changes the intended request.
    t.mock.method(SessionRequest, 'findOneAndUpdate', async (_filter, update) => ({
        ...stored,
        ...update.$set,
        __v: stored.__v + 1
    }));

    // Overlapping slot on tutor's other listing must be rejected with 409
    const overlapRes = makeRes();
    await rescheduleSessionRequest({
        params: { id: String(requestId) },
        user: { id: String(studentId) },
        body: {
            slotId: String(overlapSlotId),
            expectedSlotId: String(currentSlotId),
            expectedStatus: 'Pending',
            expectedVersion: 1
        }
    }, overlapRes);
    assert.equal(overlapRes.code, 409);
    assert.match(overlapRes.body.message, /conflicts/i);

    // Consecutive slot touching at exact boundary (150m == 150m) must succeed with 200
    const consecutiveRes = makeRes();
    await rescheduleSessionRequest({
        params: { id: String(requestId) },
        user: { id: String(studentId) },
        body: {
            slotId: String(consecutiveSlotId),
            expectedSlotId: String(currentSlotId),
            expectedStatus: 'Pending',
            expectedVersion: 1
        }
    }, consecutiveRes);
    assert.equal(consecutiveRes.code, 200);
    assert.equal(consecutiveRes.body.sessionRequest.__v, 2);
});

// Inspect the response fields that My Sessions needs for safe time selection.
test('getMySessions exposes version, scheduledEndAt, bookedSlotsByListing and tutorBusyIntervals', async t => {
    const now = Date.parse('2026-12-08T12:00:00Z');
    const studentId = oid();
    const tutorId = oid();
    const listingA = oid();
    const listingB = oid();
    const slot1 = oid();
    const slot2 = oid();

    const mySession = {
        _id: oid(),
        student: studentId,
        slotId: slot1,
        status: 'Pending',
        scheduledAt: new Date(now + 3600_000),
        scheduledEndAt: new Date(now + 5400_000),
        __v: 2,
        listing: {
            _id: listingA,
            title: 'Calculus',
            subject: 'Math',
            mode: 'Online',
            isActive: true,
            tutor: { _id: tutorId, name: 'Dr. Tutor', email: 't@example.com' },
            availableSlots: []
        }
    };

    const busyAccepted = {
        _id: oid(),
        listing: listingB,
        slotId: slot2,
        status: 'Accepted',
        scheduledAt: new Date(now + 7200_000),
        scheduledEndAt: new Date(now + 9000_000)
    };

    let sessionFindCall = 0;
    // Supply both the student's sessions and related reservations for availability checks.
    t.mock.method(SessionRequest, 'find', () => {
        sessionFindCall++;
        if (sessionFindCall === 1) return makeQuery([mySession]);
        if (sessionFindCall === 2) return makeQuery([{ listing: listingA, slotId: slot1 }]);
        return makeQuery([busyAccepted]);
    });
    // Return the tutor's other listings so the controller can combine their schedules.
    t.mock.method(TutoringListing, 'find', () => makeQuery([
        { _id: listingA, tutor: tutorId },
        { _id: listingB, tutor: tutorId }
    ]));

    const res = makeRes();
    await getMySessions({ user: { id: String(studentId) } }, res);
    assert.equal(res.code, 200);
    assert.equal(res.body.sessions[0].version, 2);
    assert.deepEqual(res.body.bookedSlotsByListing[String(listingA)], [String(slot1)]);
    assert.equal(res.body.tutorBusyIntervals[String(tutorId)].length, 1);
    assert.equal(res.body.tutorBusyIntervals[String(tutorId)][0].requestId, String(busyAccepted._id));
});

// Move the simulated clock through reminder windows and check for stale or repeated deliveries.
test('reminderService sends 24h and 1h reminders inside TutorBookingGuard and prevents duplicates or stale sends', async t => {
    const now = Date.parse('2026-12-08T12:00:00Z');
    t.mock.timers.enable({ apis: ['Date'], now });

    assert.equal(reminderService.getReminderWindowKey(new Date(now - 1000), new Date(now)), null);
    assert.equal(reminderService.getReminderWindowKey(new Date(now + 30 * 60_000), new Date(now)), '1h');
    assert.equal(reminderService.getReminderWindowKey(new Date(now + 12 * 3600_000), new Date(now)), '24h');
    assert.equal(reminderService.getReminderWindowKey(new Date(now + 25 * 3600_000), new Date(now)), null);

    const requestId = oid();
    const listingId = oid();
    const tutorId = oid();
    const studentId = oid();
    const scheduledAt = new Date(now + 2 * 3600_000); // 2h -> '24h' key

    let stored = {
        _id: requestId,
        listing: listingId,
        student: studentId,
        status: 'Accepted',
        scheduledAt,
        __v: 1
    };

    t.mock.method(SessionRequest, 'find', () => makeQuery([
        { ...stored, listing: { _id: listingId, tutor: tutorId } }
    ]));
    t.mock.method(SessionRequest, 'findById', () => makeQuery(stored));
    t.mock.method(TutoringListing, 'findById', () => makeQuery({ _id: listingId, tutor: tutorId }));
    t.mock.method(bookingProtection, 'withTutorBookingTransaction', async (_tId, fn) => fn({}));

    let existingNotifications = 0;
    t.mock.method(Notification, 'countDocuments', async () => existingNotifications);

    const sentEvents = [];
    t.mock.method(notificationService, 'notifyBookingEvent', async (payload) => {
        sentEvents.push(payload);
    });

    const firstPass = await reminderService.processUpcomingReminders(new Date(now));
    assert.equal(firstPass.length, 1);
    assert.deepEqual(firstPass[0], { sent: true, reminderKey: '24h', requestId: String(requestId) });
    assert.deepEqual(sentEvents, [
        { requestId, type: eventTypes.REMINDER, audience: 'student', reminderKey: '24h' },
        { requestId, type: eventTypes.REMINDER, audience: 'tutor', reminderKey: '24h' }
    ]);

    // Second sweep with both notifications recorded must skip without emitting duplicates
    existingNotifications = 2;
    const secondPass = await reminderService.processUpcomingReminders(new Date(now));
    assert.deepEqual(secondPass, [{ sent: false, reason: 'already-sent' }]);
    assert.equal(sentEvents.length, 2);

    // If booking was cancelled before transaction reload, skip delivery
    existingNotifications = 0;
    t.mock.method(SessionRequest, 'findById', () => makeQuery({ ...stored, status: 'Cancelled' }));
    const cancelledPass = await reminderService.processUpcomingReminders(new Date(now));
    assert.deepEqual(cancelledPass, [{ sent: false, reason: 'booking-changed' }]);
    assert.equal(sentEvents.length, 2);
});

// Use a simulated Google API to follow one event across creation, time changes and cancellation.
test('calendarSyncService creates, updates on reschedule, removes on cancel, and prevents duplicates', async t => {
    process.env.GOOGLE_CLIENT_ID = 'test-client-id';
    process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
    process.env.GOOGLE_REDIRECT_URI = 'http://localhost:3000/api/calendar/google/callback';
    process.env.JWT_SECRET = 'test-jwt-secret';

    const userId = oid();
    const state = calendarSyncService.createCalendarOAuthState(userId);
    assert.equal(calendarSyncService.verifyCalendarOAuthState(state), String(userId));
    assert.throws(() => calendarSyncService.verifyCalendarOAuthState('invalid.token.value'));

    const studentId = oid();
    const tutorId = oid();
    const requestId = oid();
    const listingId = oid();
    const start1 = new Date('2026-12-10T10:00:00Z');
    const end1 = new Date('2026-12-10T11:00:00Z');
    const start2 = new Date('2026-12-11T14:00:00Z');
    const end2 = new Date('2026-12-11T15:00:00Z');

    const studentUser = {
        _id: studentId,
        googleCalendar: {
            connected: true,
            email: 'student@gmail.com',
            calendarId: 'primary',
            accessToken: 'valid-access-token',
            refreshToken: 'refresh-token',
            tokenExpiry: new Date(Date.now() + 3600_000)
        }
    };

    const bookingDoc = {
        _id: requestId,
        student: { _id: studentId, name: 'Nour' },
        listing: {
            _id: listingId,
            title: 'Data Structures',
            subject: 'CS',
            mode: 'Online',
            tutor: { _id: tutorId, name: 'Ziad' },
            availableSlots: []
        },
        status: 'Accepted',
        scheduledAt: start1,
        scheduledEndAt: end1,
        __v: 1,
        calendarSync: { studentEventId: null, tutorEventId: null }
    };

    t.mock.method(SessionRequest, 'findById', () => makeQuery(bookingDoc));
    t.mock.method(User, 'findById', (id) => ({
        select: async () => (String(id) === String(studentId) ? studentUser : null)
    }));
    const syncUpdates = [];
    // Record calendar identifiers and synchronization results without updating a real booking.
    t.mock.method(SessionRequest, 'findByIdAndUpdate', async (_id, update) => {
        syncUpdates.push(update.$set);
        return bookingDoc;
    });

    const apiCalls = [];
    let eventExists = false;
    // Respond to calendar HTTP methods in memory so no Google account is needed.
    t.mock.method(global, 'fetch', async (url, opts) => {
        apiCalls.push({ url, method: opts.method, body: opts.body ? JSON.parse(opts.body) : null });
        if (opts.method === 'PATCH' && !eventExists) {
            return { ok: false, status: 404, json: async () => ({}) };
        }
        if (opts.method === 'POST') {
            eventExists = true;
            return { ok: true, status: 200, json: async () => ({ id: JSON.parse(opts.body).id }) };
        }
        if (opts.method === 'PATCH' && eventExists) {
            return { ok: true, status: 200, json: async () => ({ id: calendarSyncService.buildDeterministicEventId(requestId, 'student') }) };
        }
        if (opts.method === 'DELETE') {
            eventExists = false;
            return { ok: true, status: 204, json: async () => ({}) };
        }
        return { ok: false, status: 500, json: async () => ({}) };
    });

    // 1. Accept -> creates deterministic event
    const acceptedSync = await calendarSyncService.syncBookingCalendar(requestId);
    const expectedId = calendarSyncService.buildDeterministicEventId(requestId, 'student');
    assert.equal(acceptedSync.synced, true);
    assert.equal(acceptedSync.studentEventId, expectedId);
    assert.equal(apiCalls.some(c => c.method === 'POST' && c.body.id === expectedId), true);

    // 2. Reschedule -> updates existing event without duplicating
    bookingDoc.status = 'Pending';
    bookingDoc.scheduledAt = start2;
    bookingDoc.scheduledEndAt = end2;
    bookingDoc.__v = 2;
    bookingDoc.calendarSync.studentEventId = expectedId;

    const rescheduleSync = await calendarSyncService.syncBookingCalendar(requestId);
    assert.equal(rescheduleSync.studentEventId, expectedId);
    const patchCall = apiCalls.findLast(c => c.method === 'PATCH');
    assert.equal(patchCall.body.status, 'tentative');
    assert.equal(patchCall.body.start.dateTime, start2.toISOString());
    assert.match(patchCall.body.summary, /\[Pending Reschedule\]/);

    // 3. Cancel -> deletes calendar event and clears stored ID
    bookingDoc.status = 'Cancelled';
    bookingDoc.__v = 3;
    const cancelSync = await calendarSyncService.syncBookingCalendar(requestId);
    assert.equal(cancelSync.studentEventId, null);
    assert.equal(apiCalls.some(c => c.method === 'DELETE'), true);

    // Authorization check on manual sync endpoint
    const unauthRes = makeRes();
    await syncSessionToCalendar({
        params: { sessionRequestId: String(requestId) },
        user: { id: String(oid()) }
    }, unauthRes);
    assert.equal(unauthRes.code, 403);
});
