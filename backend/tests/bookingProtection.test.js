// These tests simulate competing transactions by pausing a write or commit at a known point.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const SessionRequest = require('../models/SessionRequest');
const TutoringListing = require('../models/TutoringListing');
const TutorBookingGuard = require('../models/TutorBookingGuard');
const notificationService = require('../services/notificationService');
const { updateRequestStatus } = require('../controllers/tutorRequestController');

// Supply a sample ID for the record or lookup used by this test.
const id = number => String(number).padStart(24, '0');
const tutor = id(1);
const now = Date.parse('2026-12-07T10:00:00Z');

// Build a request that can be used to test competing tutor decisions.
function pending(number, start, end) {
    const slot = { _id: id(number + 20), startsAt: new Date(now + start), endsAt: new Date(now + end) };
    return {
        _id: id(number), status: 'Pending', slotId: slot._id, scheduledAt: slot.startsAt, __v: 0,
        listing: { _id: id(number + 10), tutor, isActive: true, availableSlots: [slot] }
    };
}

// Simulate a tutor accepting the request with the revision visible on their screen.
async function approve(request) {
    const res = {
        status(code) { this.code = code; return this; },
        json(body) { this.body = body; return this; }
    };
    await updateRequestStatus({
        params: { id: request._id },
        user: { id: tutor },
        body: {
            status: 'Accepted', expectedSlotId: request.slotId,
            expectedStatus: 'Pending', expectedVersion: request.__v
        }
    }, res);
    return res;
}

// Reproduce a database conflict so the retry path can be exercised deliberately.
function writeConflict() {
    return Object.assign(new Error('Mock write conflict'), { code: 112 });
}

// This fake serializes guard holders and simulates driver retries and rollback.
// It exercises the controller/service wiring. MongoDB behavior needs integration tests.
// Model transaction attempts in memory and keep staged writes separate until commit.
function mockDatabase(t, requests, options = {}) {
    t.mock.method(Date, 'now', () => now + (options.clockOffset ?? 0));
    const stored = new Map(requests.map(request => [request._id, request]));
    const attempts = [];
    const notifications = [];
    // Stage the alert beside the write so a simulated rollback can discard both.
    t.mock.method(notificationService, 'notifyBookingEvent', async (event, session) => {
        assert.equal(session.pendingWrite?._id, event.requestId);
        if (options.notificationError) throw options.notificationError;
        session.pendingNotification = event;
    });
    let guardQueue = Promise.resolve();
    let nextWrite = options.beforeFirstWrite;
    let nextCommit = options.beforeFirstCommit;

    // Treat guard creation differently from the revision change that coordinates tutor decisions.
    t.mock.method(TutorBookingGuard, 'updateOne', async (filter, update, settings) => {
        assert.deepEqual(filter, { _id: tutor });
        if (settings.upsert) {
            assert.deepEqual(update, { $setOnInsert: { revision: 0 } });
            return;
        }
        const session = settings.session;
        assert.deepEqual(update, { $inc: { revision: 1 } });
        assert.equal(session.guarded, false);
        const previous = guardQueue;
        guardQueue = new Promise(resolve => { session.release = resolve; });
        await previous;
        session.guarded = true;
        return { matchedCount: 1 };
    });

    // Give each simulated attempt its own pending writes until the commit step succeeds.
    t.mock.method(mongoose.connection, 'transaction', async (operation, settings) => {
        assert.equal(settings.readConcern.level, 'snapshot');
        assert.equal(settings.writeConcern.w, 'majority');
        if (options.transactionError) {
            throw options.transactionError;
        }
        for (let attempt = 0; attempt < 2; attempt++) {
            const session = { guarded: false };
            attempts.push(session);
            try {
                const result = await operation(session);
                if (nextCommit) {
                    const hook = nextCommit;
                    nextCommit = undefined;
                    await hook();
                }
                if (session.pendingWrite) {
                    stored.set(session.pendingWrite._id, session.pendingWrite);
                }
                if (session.pendingNotification) {
                    notifications.push(session.pendingNotification);
                }
                options.afterCommit?.();
                return result;
            } catch (error) {
                if (error.code !== 112 || attempt === 1) {
                    throw error;
                }
            } finally {
                session.release?.();
            }
        }
    });

    // Return a simulated query result for the controller under test.
    function read(fn) {
        let activeSession;
        return {
            session(session) { activeSession = session; return this; },
            populate() { return this; },
            async lean() {
                assert.equal(activeSession?.guarded, true);
                return fn();
            }
        };
    }

    t.mock.method(SessionRequest, 'findById', requestId => read(() => stored.get(requestId)));
    // Return the listing IDs owned by this tutor for the availability query.
    t.mock.method(TutoringListing, 'find', filter => ({
        select: () => ({
            session: async session => {
                assert.equal(session.guarded, true);
                assert.deepEqual(filter, { tutor });
                return Array.from(stored.values(), request => ({ _id: request.listing._id }));
            }
        })
    }));
    // Look for an exact reservation in the test store before checking overlapping times.
    t.mock.method(SessionRequest, 'exists', filter => ({
        session: async session => {
            assert.equal(session.guarded, true);
            return Array.from(stored.values()).find(request =>
                request._id !== filter._id.$ne && request.listing._id === filter.listing &&
                request.slotId === filter.slotId && filter.status.$in.includes(request.status)
            );
        }
    }));
    // Reproduce the query for competing reservations using the records already in memory.
    t.mock.method(SessionRequest, 'find', filter => read(() =>
        Array.from(stored.values()).filter(request =>
            request._id !== filter._id.$ne && filter.listing.$in.includes(request.listing._id) &&
            filter.status.$in.includes(request.status) &&
            !(request.scheduledAt >= filter.$nor[0].scheduledAt.$gte)
        )
    ));
    // Apply a simulated update only when the saved booking still matches the caller's conditions.
    t.mock.method(SessionRequest, 'findOneAndUpdate', (filter, update, settings) => ({
        async lean() {
            assert.equal(settings.session.guarded, true);
            if (nextWrite) {
                const hook = nextWrite;
                nextWrite = undefined;
                await hook(stored, filter._id);
            }
            const request = stored.get(filter._id);
            if (request.__v !== filter.__v || request.slotId !== filter.slotId || request.status !== filter.status) {
                return null;
            }
            const updated = { ...request, ...update.$set, __v: request.__v + update.$inc.__v };
            settings.session.pendingWrite = updated;
            return updated;
        }
    }));
    return { attempts, stored, notifications };
}

for (const [label, secondStart, expected] of [
    ['overlapping slots on separate tutor listings', 90_000, [200, 409]],
    ['consecutive slots on separate tutor listings', 120_000, [200, 200]]
]) {
    // Run approvals together and compare overlapping times with bookings that only touch at their boundaries.
    test(`mocked simultaneous approvals for ${label}`, async t => {
        const first = pending(2, 60_000, 120_000);
        const second = pending(3, secondStart, 180_000);
        const { stored } = mockDatabase(t, [first, second]);
        const responses = await Promise.all([approve(first), approve(second)]);
        assert.deepEqual(responses.map(res => res.code).sort(), expected);
        assert.equal(Array.from(stored.values()).filter(request => request.status === 'Accepted').length,
            expected.filter(code => code === 200).length);
    });
}

for (const [label, changes] of [
    ['cancellation', { status: 'Cancelled' }],
    ['rescheduling', { slotId: id(99), scheduledAt: new Date(now + 180_000), scheduledEndAt: new Date(now + 240_000) }]
]) {
    // Pause one decision so the second operation tests the original version against a changed booking.
    test(`mocked acceptance racing with ${label} retries and rejects stale approval`, async t => {
        const request = pending(2, 60_000, 120_000);
        const { attempts, stored } = mockDatabase(t, [request], {
            // Change the simulated conditions just before the first write.
            beforeFirstWrite(records, requestId) {
                records.set(requestId, { ...request, ...changes, __v: 1 });
                throw writeConflict();
            }
        });
        const res = await approve(request);
        assert.equal(res.code, 409);
        assert.match(res.body.message, /request has changed/);
        assert.equal(attempts.length, 2);
        assert.deepEqual(stored.get(request._id), { ...request, ...changes, __v: 1 });
    });
}

// Advance the clock between attempts to catch code that reuses an outdated start-time check.
test('mocked transaction retry rechecks server time and discards an uncommitted write', async t => {
    const request = pending(2, 60_000, 120_000);
    const options = {
        // Interrupt the first commit attempt to exercise the controller's failure handling.
        beforeFirstCommit() {
            options.clockOffset = 60_000;
            throw writeConflict();
        }
    };
    const { attempts, stored } = mockDatabase(t, [request], options);
    const res = await approve(request);
    assert.equal(attempts.length, 2);
    assert.equal(res.code, 409);
    assert.match(res.body.message, /expired/);
    assert.deepEqual(stored.get(request._id), request);
});

// Inspect the stored version after a simulated commit error to detect a partial update.
test('mocked commit failure returns a generic error and keeps the original request', async t => {
    const request = pending(2, 60_000, 120_000);
    const { stored, notifications } = mockDatabase(t, [request], {
        // Interrupt the first commit attempt to exercise the controller's failure handling.
        beforeFirstCommit() { throw new Error('Internal test failure'); }
    });
    const res = await approve(request);
    assert.equal(res.code, 500);
    assert.deepEqual(res.body, { message: 'Failed to update request status.' });
    assert.deepEqual(stored.get(request._id), request);
    assert.equal(notifications.length, 0);
    assert.equal((await approve(request)).code, 200);
    assert.equal(notifications.length, 1);
});

// Force the alert write to fail after staging a decision and check both records.
test('mocked notification write failure rolls back the booking', async t => {
    const request = pending(2, 60_000, 120_000);
    const { stored, notifications } = mockDatabase(t, [request], {
        notificationError: new Error('Notification storage unavailable')
    });
    assert.equal((await approve(request)).code, 500);
    assert.deepEqual(stored.get(request._id), request);
    assert.equal(notifications.length, 0);
});

// Count final alerts rather than attempts because a transaction callback can run more than once.
test('a mocked retry after staging both writes commits one notification', async t => {
    const request = pending(2, 60_000, 120_000);
    const { attempts, notifications } = mockDatabase(t, [request], {
        // Interrupt the first commit attempt to exercise the controller's failure handling.
        beforeFirstCommit() { throw writeConflict(); }
    });
    assert.equal((await approve(request)).code, 200);
    assert.equal(attempts.length, 2);
    assert.equal(notifications.length, 1);
});

// Distinguish a lost acknowledgement from a failed commit by inspecting the stored result.
test('a mocked lost commit response returns 503 with both writes committed exactly once', async t => {
    const request = pending(2, 60_000, 120_000);
    const { stored, notifications } = mockDatabase(t, [request], {
        // Simulate a lost reply after the data was already saved.
        afterCommit() {
            throw Object.assign(new Error('Commit acknowledgement lost'), {
                // Tell the transaction code which type of database failure to handle.
                hasErrorLabel: label => label === 'UnknownTransactionCommitResult'
            });
        }
    });
    assert.equal((await approve(request)).code, 503);
    assert.equal(stored.get(request._id).status, 'Accepted');
    assert.equal(notifications.length, 1);
    assert.equal((await approve(request)).code, 409);
    assert.equal(notifications.length, 1);
});

for (const [label, error] of [
    ['standalone MongoDB', Object.assign(new Error('Transactions unsupported'), { code: 20 })],
    ['unavailable MongoDB', Object.assign(new Error('Internal connection details'), { name: 'MongoServerSelectionError' })],
    ['unknown commit outcome', Object.assign(new Error('Internal commit details'), {
        // Tell the transaction code which type of database failure to handle.
        hasErrorLabel: label => label === 'UnknownTransactionCommitResult'
    })]
]) {
    // Feed each database failure into the controller and check that the response stays safe for the client.
    test(`mocked ${label} returns 503 without an unsafe approval`, async t => {
        const request = pending(2, 60_000, 120_000);
        const { stored } = mockDatabase(t, [request], { transactionError: error });
        const res = await approve(request);
        assert.equal(res.code, 503);
        assert.match(res.body.message, /temporarily unavailable/);
        assert.deepEqual(stored.get(request._id), request);
    });
}
