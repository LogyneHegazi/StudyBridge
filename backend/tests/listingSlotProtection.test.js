// Replace the database methods to inspect the slot IDs, timestamps and ownership conditions passed to them.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const TutoringListing = require('../models/TutoringListing');
const SessionRequest = require('../models/SessionRequest');
const { updateListing, deleteListing } = require('../controllers/tutoringListingController');

// Create a sample MongoDB ID without inserting any data.
const oid = () => new mongoose.Types.ObjectId();
const tutor = oid();
const start = new Date('2027-01-01T10:00:30Z');
const end = new Date('2027-01-01T11:00:30Z');

// Capture status and JSON just as an Express response would.
function res() {
    return { status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
}

// Temporarily replace a database dependency with a controlled test result.
function stub(object, name, value) {
    const original = object[name];
    object[name] = value;
    return () => { object[name] = original; };
}

// Prepare the sample records and substitute queries needed by this test.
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
    // Expose the captured queries and a cleanup callback so each scenario can undo its replacements.
    return { slot, listing, calls, restore: () => restore.forEach(fn => fn()) };
}

// Build the submitted listing fields for this editing scenario.
const body = slots => ({
    title: 't', subject: 's', description: 'd', mode: 'Online', availableSlots: slots
});

// Compare stored IDs and timestamps after a form round trip that only displays minutes.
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

// Check that a newly added time cannot accidentally inherit an existing booking reference.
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

// Try both removing and moving the booked time and check that no update reaches the database.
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

// Change an unrelated slot to verify the protection does not freeze the whole listing.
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

// Check the history lookup prevents a delete from reaching the database.
test('a listing with booking history cannot be deleted (409)', async () => {
    const t = setup({ hasBookings: true });
    try {
        const response = res();
        await deleteListing({ params: { id: String(t.listing._id) }, user: { id: String(tutor) } }, response);
        assert.equal(response.code, 409);
        assert.equal(t.calls.deleted, false);
    } finally { t.restore(); }
});

// Allow the delete path when the history lookup finds no requests.
test('an unused listing can still be deleted', async () => {
    const t = setup({});
    try {
        const response = res();
        await deleteListing({ params: { id: String(t.listing._id) }, user: { id: String(tutor) } }, response);
        assert.equal(response.code, 200);
        assert.equal(t.calls.deleted, true);
    } finally { t.restore(); }
});
