// Simulate the tutor dashboard sending the slot, status and revision from its last read.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const SessionRequest = require('../models/SessionRequest');
const TutoringListing = require('../models/TutoringListing');
const bookingProtection = require('../services/bookingProtection');
const notificationService = require('../services/notificationService');
const { eventTypes } = require('../models/Notification');
const { getIncomingRequests, updateRequestStatus } = require('../controllers/tutorRequestController');
const { rescheduleSessionRequest, cancelSessionRequest } = require('../controllers/sessionRequestController');

const now = Date.parse('2026-12-07T10:00:00.000Z');
const tutor = '000000000000000000000001';
const listingId = '000000000000000000000002';
const requestId = '000000000000000000000003';
const slotId = '000000000000000000000004';
const otherSlot = '000000000000000000000005';
const student = '000000000000000000000006';

// Build a sample tutoring request with the fields needed for a tutor decision.
function booking(status = 'Pending', start = 60_000, end = 120_000) {
    const slot = { _id: slotId, startsAt: new Date(now + start), endsAt: new Date(now + end) };
    return {
        _id: requestId, slotId, status, student, __v: 2, scheduledAt: slot.startsAt,
        listing: { _id: listingId, tutor, isActive: true, title: 'Algebra', availableSlots: [slot] }
    };
}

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
        session() { return this; },
        populate() { return this; },
        sort() { return this; },
        lean: async () => result
    };
}

// Exercise the status endpoint with a simulated tutor and booking revision.
async function update(t, request, status, options = {}) {
    t.mock.method(Date, 'now', () => now);
    const session = {};
    t.mock.method(bookingProtection, 'withTutorBookingTransaction', async (id, operation) =>
        operation(session)
    );
    t.mock.method(bookingProtection, 'withBookingTransaction', async operation => operation(session));
    const notify = t.mock.method(notificationService, 'notifyBookingEvent', async () => {});
    t.mock.method(SessionRequest, 'findById', () => query(request));
    t.mock.method(TutoringListing, 'find', () => ({
        select: () => ({ session: async () => (options.listings ?? [listingId]).map(_id => ({ _id })) })
    }));
    t.mock.method(SessionRequest, 'exists', () => ({ session: async () => options.exactReservation ?? null }));
    t.mock.method(SessionRequest, 'find', () => query(options.conflicts ?? []));
    const write = t.mock.method(SessionRequest, 'findOneAndUpdate', (filter, change) =>
        query(options.race ? null : { ...request, ...change.$set, __v: (request.__v ?? 0) + 1 })
    );
    const res = response();
    await updateRequestStatus({
        params: { id: options.id ?? requestId },
        user: { id: options.user ?? tutor },
        body: {
            status, expectedSlotId: slotId, expectedStatus: request?.status ?? 'Pending',
            expectedVersion: request?.__v ?? 0, ...options.body
        }
    }, res);
    return { ...res, writes: write.mock.calls, notifications: notify.mock.calls, session };
}

// Inspect the database filter to see how the previous slot, status and version protect the write.
test('accepts a future request using an atomic status, slot and version match', async t => {
    const request = booking();
    const { code, body, writes, notifications, session } = await update(t, request, 'Accepted');
    assert.equal(code, 200);
    assert.equal(body.request.status, 'Accepted');
    assert.equal(body.request.version, 3);
    assert.equal(body.request.scheduledEndAt, request.listing.availableSlots[0].endsAt);
    assert.deepEqual(writes[0].arguments[0], {
        _id: requestId, listing: listingId, status: 'Pending', slotId, __v: 2
    });
    assert.deepEqual(writes[0].arguments[1], {
        $set: { status: 'Accepted', scheduledEndAt: request.listing.availableSlots[0].endsAt },
        $inc: { __v: 1 }
    });
    assert.deepEqual(notifications.map(call => call.arguments), [[{ requestId, type: eventTypes.ACCEPTED }, session]]);
});

// A tutor can clear a pending request even if its time has passed or disappeared.
test('rejects an expired pending request even if its slot is missing', async t => {
    const request = booking('Pending', -60_000, 0);
    request.listing.availableSlots = [];
    const { code, body, notifications, session } = await update(t, request, 'Rejected');
    assert.equal(code, 200);
    assert.equal(body.request.scheduledEndAt, null);
    assert.deepEqual(notifications.map(call => call.arguments), [[{ requestId, type: eventTypes.REJECTED }, session]]);
});

const invalidActions = [
    ['acceptance after the start', () => booking('Pending', -1), 'Accepted', {}, 409, /expired/],
    ['acceptance at the start', () => booking('Pending', 0), 'Accepted', {}, 409, /expired/],
    ['premature completion', () => booking('Accepted', -1, 1), 'Completed', {}, 409, /end time/],
    ['missing slot', () => ({ ...booking('Accepted'), slotId: otherSlot }), 'Completed',
        { body: { expectedSlotId: otherSlot } }, 409, /original time slot/],
    ['missing acceptance slot', () => ({ ...booking(), slotId: otherSlot }), 'Accepted',
        { body: { expectedSlotId: otherSlot } }, 409, /original time slot/],
    ['changed slot start', () => ({ ...booking('Accepted'), scheduledAt: new Date(now) }), 'Completed', {}, 409, /original time slot/],
    ['invalid slot end', () => booking('Accepted', -100, -101), 'Completed', {}, 409, /original time slot/],
    ['invalid transition', () => booking(), 'Completed', {}, 400, /status change/],
    ...['Rejected', 'Cancelled', 'Completed'].map(status =>
        [`update from ${status}`, () => booking(status), 'Accepted', {}, 400, /status change/]
    ),
    ['wrong tutor', () => booking(), 'Accepted', { user: student }, 403, /authorized/],
    ['missing listing', () => ({ ...booking(), listing: null }), 'Rejected', {}, 404, /not found/],
    ['missing request', () => null, 'Rejected', {}, 404, /not found/],
    ['stale reschedule', () => ({ ...booking(), slotId: otherSlot, __v: 3 }), 'Accepted',
        { body: { expectedVersion: 2 } }, 409, /changed/],
    ['stale cancellation', () => ({ ...booking('Cancelled'), __v: 3 }), 'Rejected',
        { body: { expectedStatus: 'Pending', expectedVersion: 2 } }, 409, /changed/],
    ['stale move back to original slot', () => ({ ...booking(), __v: 4 }), 'Accepted',
        { body: { expectedVersion: 2 } }, 409, /changed/],
    ['invalid request ID', () => booking(), 'Accepted', { id: 'bad' }, 400, /request ID/],
    ['invalid slot ID', () => booking(), 'Accepted', { body: { expectedSlotId: 'bad' } }, 400, /expectedSlotId/],
    ['invalid expected status', () => booking(), 'Accepted', { body: { expectedStatus: 'Unknown' } }, 400, /expectedStatus/],
    ['invalid or missing version', () => booking(), 'Accepted', { body: { expectedVersion: undefined } }, 400, /expectedVersion/],
    ['invalid target status', () => booking(), 'Cancelled', {}, 400, /target status/],
    ['overlapping booking', () => booking(), 'Accepted',
        { conflicts: [booking('Accepted', 90_000, 150_000)] }, 409, /conflicts/],
    ['identical interval', () => booking(), 'Accepted',
        { conflicts: [booking('Accepted')] }, 409, /conflicts/],
    ['contained interval', () => booking(), 'Accepted',
        { conflicts: [booking('Accepted', 70_000, 80_000)] }, 409, /conflicts/],
    ['containing interval', () => booking(), 'Accepted',
        { conflicts: [booking('Accepted', 50_000, 130_000)] }, 409, /conflicts/],
    ['unresolved historical booking that might overlap', () => booking(), 'Accepted',
        { conflicts: [{ ...booking('Completed', -120_000, -60_000), slotId: otherSlot }] }, 409, /could not be verified/],
    ['historical booking with invalid saved start', () => booking(), 'Accepted',
        { conflicts: [{ ...booking('Completed', -120_000, -60_000), scheduledAt: 'damaged' }] }, 409, /could not be verified/],
    ['another exact-slot reservation', () => booking(), 'Accepted',
        { exactReservation: { _id: requestId } }, 409, /already booked/]
];

for (const [label, makeRequest, status, options, expectedCode, message] of invalidActions) {
    // Run each invalid decision against the same controller and check its expected refusal.
    test(`blocks ${label}`, async t => {
        const { code, body, writes, notifications } = await update(t, makeRequest(), status, options);
        assert.equal(code, expectedCode);
        assert.match(body.message, message);
        assert.equal(writes.length, 0);
        assert.equal(notifications.length, 0);
    });
}

for (const end of [-1, 0]) {
    // Place the clock exactly at or beyond the end to test the completion boundary.
    test(`completes at or past the scheduled end (offset ${end})`, async t => {
        const { code, body, notifications, session } = await update(t, booking('Accepted', -60_000, end), 'Completed');
        assert.equal(code, 200);
        assert.equal(body.request.status, 'Completed');
        assert.deepEqual(notifications.map(call => call.arguments), [[{ requestId, type: eventTypes.COMPLETED }, session]]);
    });
}

// Simulate a write that no longer matches the original booking revision.
test('returns 409 if the request changes between the read and write', async t => {
    const { code, writes } = await update(t, booking(), 'Accepted', { race: true });
    assert.equal(code, 409);
    assert.equal(writes.length, 1);
});

// Exercise the first versioned update of an older record with no version field.
test('supports a legacy request with no stored version', async t => {
    const request = booking();
    delete request.__v;
    const { code, body, writes } = await update(t, request, 'Accepted');
    assert.equal(code, 200);
    assert.deepEqual(writes[0].arguments[0].__v, { $exists: false });
    assert.equal(body.request.version, 1);
});

// Arrange adjacent times to distinguish a shared boundary from an actual overlap.
test('allows consecutive bookings and an earlier booking with a verified end', async t => {
    const historical = booking('Completed', -120_000, -60_000);
    historical.scheduledEndAt = new Date(now - 60_000);
    historical.listing.availableSlots = [];
    const { code } = await update(t, booking(), 'Accepted', {
        conflicts: [historical, booking('Accepted', 0, 60_000), booking('Accepted', 120_000, 180_000)]
    });
    assert.equal(code, 200);
});

// Remove the original slot after acceptance so completion must use the saved end.
test('completes using the saved end when the live slot has been removed', async t => {
    const request = booking('Accepted', -60_000, -1);
    request.scheduledEndAt = request.listing.availableSlots[0].endsAt;
    request.listing.availableSlots = [];
    const { code } = await update(t, request, 'Completed');
    assert.equal(code, 200);
});

// Change the end in the listing to check that the original agreement still governs approval.
test('blocks acceptance if the live slot end disagrees with a saved end', async t => {
    const request = booking();
    request.scheduledEndAt = new Date(now + 130_000);
    const { code, body } = await update(t, request, 'Accepted');
    assert.equal(code, 409);
    assert.match(body.message, /original time slot/);
});

// Mix complete and incomplete schedules while checking the tutor ownership query.
test('incoming requests are scoped by tutor and tolerate missing slots', async t => {
    const healthy = booking();
    delete healthy.__v;
    const damaged = { ...booking(), slotId: otherSlot };
    const listingQuery = t.mock.method(TutoringListing, 'find', () => ({
        select: async () => [{ _id: listingId }]
    }));
    const incomingQuery = query([healthy, damaged, { ...booking(), listing: null }]);
    const populate = t.mock.method(incomingQuery, 'populate');
    const requestQuery = t.mock.method(SessionRequest, 'find', () => incomingQuery);
    const res = response();
    await getIncomingRequests({ user: { id: tutor } }, res);
    assert.equal(res.code, 200);
    assert.deepEqual(listingQuery.mock.calls[0].arguments[0], { tutor });
    assert.deepEqual(requestQuery.mock.calls[0].arguments[0], { listing: { $in: [listingId] } });
    assert.deepEqual(populate.mock.calls[1].arguments[0].match, { tutor });
    assert.equal(res.body.requests.length, 2);
    assert.equal(res.body.requests[0].version, 0);
    assert.equal(res.body.requests[0].scheduledEndAt, healthy.listing.availableSlots[0].endsAt);
    assert.equal(res.body.requests[1].scheduledEndAt, null);
    assert.equal(res.body.requests[0].listing.availableSlots, undefined);
});

for (const [handler, status] of [[rescheduleSessionRequest, 'Pending'], [cancelSessionRequest, 'Cancelled']]) {
    // Check that a student change also makes an older tutor decision stale.
    test(`UC5 ${handler.name} increments the request version atomically`, async t => {
        t.mock.timers.enable({ apis: ['Date'], now });
        const request = booking('Accepted');
        request.scheduledAt = new Date(Date.now() + 60_000);
        request.scheduledEndAt = new Date(now + 90_000);
        t.mock.method(bookingProtection, 'withTutorBookingTransaction', async (id, operation) => operation({}));
        t.mock.method(notificationService, 'notifyBookingEvent', async () => {});
        t.mock.method(SessionRequest, 'findById', () => query(request));
        const listing = {
            _id: listingId,
            tutor,
            isActive: true,
            availableSlots: { id: () => ({
                _id: new mongoose.Types.ObjectId(otherSlot),
                startsAt: new Date(now + 120_000),
                endsAt: new Date(now + 180_000)
            }) }
        };
        t.mock.method(TutoringListing, 'findById', () => ({
            select: () => query(listing), session: async () => listing
        }));
        t.mock.method(TutoringListing, 'find', () => ({
            select: () => ({ session: async () => [{ _id: listingId }] })
        }));
        t.mock.method(SessionRequest, 'find', () => query([]));
        t.mock.method(SessionRequest, 'exists', () => ({ session: async () => null }));
        const write = t.mock.method(SessionRequest, 'findOneAndUpdate', async () => request);
        const res = response();
        await handler({ params: { id: requestId }, user: { id: student }, body: { slotId: otherSlot } }, res);
        assert.equal(res.code, 200);
        assert.equal(write.mock.calls[0].arguments[1].$set.status, status);
        assert.equal(write.mock.calls[0].arguments[0].__v, 2);
        assert.deepEqual(write.mock.calls[0].arguments[1].$inc, { __v: 1 });
        if (handler === rescheduleSessionRequest) {
            assert.equal(write.mock.calls[0].arguments[1].$set.scheduledEndAt.getTime(), now + 180_000);
        }
    });
}
