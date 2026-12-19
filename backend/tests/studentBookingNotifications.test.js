// Stage the booking and alert together so a simulated failure can test rollback.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const SessionRequest = require('../models/SessionRequest');
const TutoringListing = require('../models/TutoringListing');
const { eventTypes } = require('../models/Notification');
const bookingProtection = require('../services/bookingProtection');
const notificationService = require('../services/notificationService');
const {
    createSessionRequest, rescheduleSessionRequest, cancelSessionRequest
} = require('../controllers/sessionRequestController');

// Supply a sample ID for the record or lookup used by this test.
const id = () => new mongoose.Types.ObjectId();
const tutor = id();
const student = id();
const listingId = id();
const requestId = id();
const oldSlotId = id();
const newSlotId = id();
const now = Date.parse('2026-12-07T10:00:00Z');
// Create a time range relative to the test clock so dates stay predictable.
const slot = (id, minutes) => ({
    _id: id, startsAt: new Date(now + minutes * 60_000), endsAt: new Date(now + (minutes + 30) * 60_000)
});
const oldSlot = slot(oldSlotId, 30);
const newSlot = slot(newSlotId, 90);

// Set up a controlled booking and capture changes without using the team's database.
function fixture(t, options = {}) {
    t.mock.timers.enable({ apis: ['Date'], now });
    const initial = {
        _id: requestId, listing: listingId, student, slotId: oldSlotId, status: 'Accepted',
        scheduledAt: oldSlot.startsAt, scheduledEndAt: oldSlot.endsAt, __v: 2
    };
    let stored = options.create ? null : initial;
    const events = [];
    let staged;
    let attempts = 0;
    const listing = {
        _id: listingId, tutor, isActive: !options.inactive,
        availableSlots: { id: value => [oldSlot, options.slot ?? newSlot].find(s => String(s._id) === String(value)) }
    };
    // Supply the saved listing that links the booking to its tutor.
    t.mock.method(TutoringListing, 'findById', () => ({
        select: () => ({ lean: async () => options.missingListing ? null : { tutor } }),
        session: async session => {
            assert.equal(session, staged);
            return options.missingListing ? null : listing;
        }
    }));
    // Imitate the tutor-wide listing query used to find other commitments.
    t.mock.method(TutoringListing, 'find', () => ({
        select: () => ({
            session: async session => {
                assert.equal(session, staged);
                return [{ _id: listingId }];
            }
        })
    }));
    // Return the stored revision so student actions can detect a competing update.
    t.mock.method(SessionRequest, 'findById', () => ({
        lean: async () => stored,
        session: session => {
            assert.equal(session, staged);
            return { lean: async () => stored };
        }
    }));
    // Simulate the search for other busy intervals during a change of time.
    t.mock.method(SessionRequest, 'find', () => ({
        session: session => {
            assert.equal(session, staged);
            return {
                populate: () => ({ lean: async () => [] })
            };
        }
    }));
    // Control whether an exact slot reservation already exists.
    t.mock.method(SessionRequest, 'exists', query => ({
        session: async session => {
            assert.equal(session, staged);
            assert.deepEqual(query.status.$in, ['Pending', 'Accepted', 'Completed']);
            return options.conflict ? { _id: id() } : null;
        }
    }));
    // Stage the simulated changes together so a failed callback can discard them.
    async function transact(run) {
        if (options.beforeGuard) stored = options.beforeGuard(stored);
        const totalAttempts = options.retry ? 2 : 1;
        for (let attempt = 1; attempt <= totalAttempts; attempt++) {
            staged = {};
            attempts++;
            const result = await run(staged);
            if (attempt < totalAttempts) continue;
            stored = staged.booking;
            if (staged.event) events.push(staged.event);
            if (options.uncertain) throw new bookingProtection.BookingError(503, 'Commit could not be confirmed.');
            return result;
        }
    }
    // Enter the simulated tutor guard so the test can insert another action before the read.
    t.mock.method(bookingProtection, 'withTutorBookingTransaction', async (owner, run) => {
        assert.equal(owner, tutor);
        return transact(run);
    });
    t.mock.method(bookingProtection, 'withBookingTransaction', transact);
    // Stage a new request until the simulated transaction succeeds.
    t.mock.method(SessionRequest.prototype, 'save', async function ({ session }) {
        assert.equal(session, staged);
        this.__v = 0;
        staged.booking = this;
        return this;
    });
    // Check the expected version before accepting a change to the in-memory booking.
    t.mock.method(SessionRequest, 'findOneAndUpdate', async (filter, update, { session }) => {
        assert.equal(session, staged);
        assert.deepEqual(filter, {
            _id: stored._id, listing: stored.listing, student: String(student),
            slotId: stored.slotId, status: stored.status, __v: stored.__v
        });
        assert.deepEqual(update.$inc, { __v: 1 });
        staged.booking = { ...stored, ...update.$set, __v: stored.__v + 1 };
        return staged.booking;
    });
    // Stage the matching alert and allow the test to deliberately fail delivery.
    t.mock.method(notificationService, 'notifyBookingEvent', async (event, session) => {
        assert.equal(session, staged);
        assert.equal(String(event.requestId), String(staged.booking._id));
        if (options.notificationFailure) throw new Error('Notification storage failed.');
        staged.event = { ...event, version: staged.booking.__v, recipient: listing.tutor };
    });
    // Invoke the selected controller with test request data and capture its response.
    async function call(handler, body = {}, actor = student) {
        const res = {
            status(code) { this.code = code; return this; },
            json(value) { this.body = value; return this; }
        };
        await handler({ params: { id: String(requestId) }, body, user: { id: String(actor) } }, res);
        return { code: res.code, body: res.body };
    }
    // Give assertions access to committed state and the number of transaction attempts.
    return { call, events, get stored() { return stored; }, get attempts() { return attempts; } };
}

const createBody = { listingId: String(listingId), slotId: String(newSlotId), message: ' Algebra ' };
const rescheduleBody = { slotId: String(newSlotId) };
const mutations = [
    [createSessionRequest, eventTypes.REQUESTED, createBody, 201, 'Tutoring session requested successfully!'],
    [rescheduleSessionRequest, eventTypes.RESCHEDULED, rescheduleBody, 200, 'Session rescheduled successfully! Status reset to Pending.'],
    [cancelSessionRequest, eventTypes.CANCELLED, {}, 200, 'Session cancelled successfully.']
];

for (const [handler, type, body, status, message] of mutations) {
    // Compare the alert recipient and revision with the booking actually committed.
    test(`${type} commits with the matching booking, tutor and existing response shape`, async t => {
        const db = fixture(t, { create: handler === createSessionRequest, retry: true });
        const result = await db.call(handler, body);
        assert.equal(result.code, status);
        assert.deepEqual(result.body, { message, sessionRequest: db.stored });
        assert.equal(db.attempts, 2);
        assert.deepEqual(db.events, [{ type, requestId: db.stored._id, version: status === 201 ? 0 : 3, recipient: tutor }]);
        if (handler !== cancelSessionRequest) {
            assert.equal(db.stored.status, 'Pending');
            assert.equal(db.stored.scheduledEndAt.getTime(), newSlot.endsAt.getTime());
        } else {
            assert.equal(db.stored.status, 'Cancelled');
            assert.equal(db.stored.scheduledEndAt.getTime(), oldSlot.endsAt.getTime());
        }
    });

    // Force alert delivery to fail and check that the booking remains unchanged.
    test(`${type} rolls back on notification storage failure`, async t => {
        const db = fixture(t, { create: handler === createSessionRequest, notificationFailure: true });
        const before = db.stored;
        const { code } = await db.call(handler, body);
        assert.equal(code, 500);
        assert.equal(db.stored, before);
        assert.deepEqual(db.events, []);
    });
}

for (const [label, handler, body, actor, options, status] of [
    ['own listing', createSessionRequest, createBody, tutor, { create: true }, 400],
    ['invalid listing', createSessionRequest, createBody, student, { create: true, missingListing: true }, 404],
    ['invalid slot', createSessionRequest, { ...createBody, slotId: 'invalid' }, student, { create: true }, 400],
    ['past slot', createSessionRequest, createBody, student, { create: true, slot: slot(newSlotId, -1) }, 400],
    ['reserved slot', createSessionRequest, createBody, student, { create: true, conflict: true }, 400],
    ['another student rescheduling', rescheduleSessionRequest, rescheduleBody, id(), {}, 403],
    ['another student cancelling', cancelSessionRequest, {}, id(), {}, 403],
    ['competing booking revision', rescheduleSessionRequest, rescheduleBody, student,
        // Change the booking before the protected operation reads it again.
        { beforeGuard: current => ({ ...current, __v: 3 }) }, 409],
    ['competing acceptance', cancelSessionRequest, {}, student,
        // Change the booking before the protected operation reads it again.
        { beforeGuard: current => ({ ...current, __v: 3, status: 'Accepted' }) }, 409]
]) {
    // Exercise refusal paths and check that none creates a misleading alert.
    test(`${label} produces no booking notification`, async t => {
        const db = fixture(t, options);
        const result = await db.call(handler, body, actor);
        assert.equal(result.code, status);
        assert.deepEqual(db.events, []);
    });
}

// Compare event identities across legitimate moves and a repeated cancellation.
test('legitimate reschedules use distinct revisions and repeat cancellation is rejected', async t => {
    const db = fixture(t);
    assert.equal((await db.call(rescheduleSessionRequest, rescheduleBody)).code, 200);
    assert.equal((await db.call(rescheduleSessionRequest, { slotId: String(oldSlotId) })).code, 200);
    assert.equal((await db.call(cancelSessionRequest)).code, 200);
    assert.equal((await db.call(cancelSessionRequest)).code, 400);
    assert.deepEqual(db.events.map(event => [event.type, event.version]), [
        [eventTypes.RESCHEDULED, 3], [eventTypes.RESCHEDULED, 4], [eventTypes.CANCELLED, 5]
    ]);
});

// Simulate losing a reply after commit, then check the final write count.
test('an unconfirmed commit returns 503 after a single committed change and notification', async t => {
    const db = fixture(t, { uncertain: true });
    const res = await db.call(cancelSessionRequest);
    assert.equal(res.code, 503);
    assert.equal(db.stored.status, 'Cancelled');
    assert.equal((await db.call(cancelSessionRequest)).code, 400);
    assert.equal(db.events.length, 1);
});

// Remove the tutor reference to check that cancellation still works without an invented alert.
test('an orphaned future booking remains cancellable by its student without a guessed recipient', async t => {
    const db = fixture(t, { missingListing: true });
    assert.equal((await db.call(cancelSessionRequest, {}, id())).code, 403);
    assert.equal((await db.call(cancelSessionRequest)).code, 200);
    assert.equal(db.stored.status, 'Cancelled');
    assert.equal(db.stored.__v, 3);
    assert.deepEqual(db.events, []);
});
