const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const TutoringListing = require('../models/TutoringListing');
const SessionRequest = require('../models/SessionRequest');
const { updateListing, deleteListing } = require('../controllers/tutoringListingController');

const oid = () => new mongoose.Types.ObjectId();
const tutor = oid();
const start = new Date('2027-01-01T10:00:30Z');
const end = new Date('2027-01-01T11:00:30Z');

function res() {
    return { status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
}

function stub(object, name, value) {
    const original = object[name];
    object[name] = value;
    return () => { object[name] = original; };
}

function setup({ booked = false, hasBookings = false }) {
    const slot = { _id: oid(), startsAt: start, endsAt: end };
    const listing = { _id: oid(), tutor, availableSlots: [slot] };
    const calls = { updated: null, deleted: false };
    const restore = [
        stub(TutoringListing, 'findOne', async () => listing),
        stub(TutoringListing, 'exists', async () => ({ _id: listing._id })),
        stub(TutoringListing, 'findOneAndUpdate', async (_f, update) => { calls.updated = update; return { ...listing, ...update }; }),
        stub(TutoringListing, 'findOneAndDelete', async () => { calls.deleted = true; return listing; }),
        stub(SessionRequest, 'find', () => ({ select() { return this; }, lean: async () => (booked ? [{ slotId: slot._id }] : []) })),
        stub(SessionRequest, 'exists', async () => (hasBookings ? { _id: oid() } : null))
    ];
    return { slot, listing, calls, restore: () => restore.forEach(fn => fn()) };
}

const body = slots => ({
    title: 't', subject: 's', description: 'd', mode: 'Online', availableSlots: slots
});

test('editing a listing keeps the id and exact times of untouched slots', async () => {
    const t = setup({});
    try {
        const response = res();
        await updateListing({
            params: { id: String(t.listing._id) }, user: { id: String(tutor) },
            body: body([{ _id: String(t.slot._id), startsAt: '2027-01-01T10:00:00Z', endsAt: '2027-01-01T11:00:00Z' }])
        }, response);
        assert.equal(response.code, 200);
        const [saved] = t.calls.updated.availableSlots;
        assert.equal(String(saved._id), String(t.slot._id));
        assert.equal(saved.startsAt.getTime(), start.getTime());
    } finally { t.restore(); }
});

test('new slots without an id are added, old ids are not reused for them', async () => {
    const t = setup({});
    try {
        const response = res();
        await updateListing({
            params: { id: String(t.listing._id) }, user: { id: String(tutor) },
            body: body([{ startsAt: '2027-02-01T10:00:00Z', endsAt: '2027-02-01T11:00:00Z' }, { _id: String(oid()), startsAt: '2027-03-01T10:00:00Z', endsAt: '2027-03-01T11:00:00Z' }])
        }, response);
        assert.equal(response.code, 200);
        assert.ok(t.calls.updated.availableSlots.every(slot => slot._id === undefined));
    } finally { t.restore(); }
});

test('a booked slot cannot be removed or moved (409)', async () => {
    const replacements = [
        [{ startsAt: '2027-02-01T10:00:00Z', endsAt: '2027-02-01T11:00:00Z' }],
        'moved'
    ];
    for (const replacement of replacements) {
        const t = setup({ booked: true });
        const payload = replacement === 'moved'
            ? [{ _id: String(t.slot._id), startsAt: '2027-02-01T10:00:00Z', endsAt: '2027-02-01T11:00:00Z' }]
            : replacement;
        try {
            const response = res();
            await updateListing({ params: { id: String(t.listing._id) }, user: { id: String(tutor) }, body: body(payload) }, response);
            assert.equal(response.code, 409);
            assert.equal(t.calls.updated, null);
        } finally { t.restore(); }
    }
});

test('a booked slot can stay while other slots change', async () => {
    const t = setup({ booked: true });
    try {
        const response = res();
        await updateListing({
            params: { id: String(t.listing._id) }, user: { id: String(tutor) },
            body: body([
                { _id: String(t.slot._id), startsAt: '2027-01-01T10:00:00Z', endsAt: '2027-01-01T11:00:00Z' },
                { startsAt: '2027-04-01T10:00:00Z', endsAt: '2027-04-01T11:00:00Z' }
            ])
        }, response);
        assert.equal(response.code, 200);
    } finally { t.restore(); }
});

test('a listing with booking history cannot be deleted (409)', async () => {
    const t = setup({ hasBookings: true });
    try {
        const response = res();
        await deleteListing({ params: { id: String(t.listing._id) }, user: { id: String(tutor) } }, response);
        assert.equal(response.code, 409);
        assert.equal(t.calls.deleted, false);
    } finally { t.restore(); }
});

test('an unused listing can still be deleted', async () => {
    const t = setup({});
    try {
        const response = res();
        await deleteListing({ params: { id: String(t.listing._id) }, user: { id: String(tutor) } }, response);
        assert.equal(response.code, 200);
        assert.equal(t.calls.deleted, true);
    } finally { t.restore(); }
});
