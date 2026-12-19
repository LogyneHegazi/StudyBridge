// Run controller and schema checks with sample students, tutors and bookings.
// UC6 (Mira): verified post-session reviews.
// Run with: node --test tests/reviews.test.js
const assert = require('node:assert/strict');
const { test, beforeEach } = require('node:test');
const mongoose = require('mongoose');
const Review = require('../models/Review');
const SessionRequest = require('../models/SessionRequest');
const controller = require('../controllers/reviewController');

// Create a sample MongoDB ID without inserting any data.
const oid = () => new mongoose.Types.ObjectId();
const studentId = oid();
const tutorId = oid();
const sessionId = oid();

// Provide a lightweight Express response for checking status codes and response bodies.
function makeRes() {
    return {
        status(code) { this.code = code; return this; },
        json(body) { this.body = body; return this; }
    };
}

// Let the controller chain queries against test data without connecting to MongoDB.
function chain(result) {
    return {
        select() { return this; },
        populate() { return this; },
        sort() { return this; },
        then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); }
    };
}

let booking;
let created;

// Restore a predictable session and review store before each independent test.
beforeEach(() => {
    booking = { _id: sessionId, student: studentId, status: 'Completed', listing: { _id: oid(), tutor: tutorId } };
    created = null;
    SessionRequest.findById = () => chain(booking);
    Review.exists = async () => null;
    Review.create = async doc => { created = doc; return { _id: oid(), ...doc }; };
});

// Send the sample review through the controller with a simulated student identity.
const post = (body, user = studentId) => {
    const res = makeRes();
    return controller.createReview({ body, user: { id: String(user) } }, res).then(() => res);
};

// Inspect the saved review to see how its participant IDs come from the booking.
test('creates a review for a completed own session, tutor taken from the listing', async () => {
    const fakeTutor = oid();
    const res = await post({ sessionRequest: String(sessionId), tutor: String(fakeTutor), student: String(oid()), rating: 5, comment: '  Great help  ' });
    assert.equal(res.code, 201);
    assert.equal(String(created.tutor), String(tutorId));
    assert.equal(String(created.student), String(studentId));
    assert.equal(created.comment, 'Great help');
});

// Simulate a session lookup with no result before trying to save feedback.
test('rejects a missing session', async () => {
    booking = null;
    const res = await post({ sessionRequest: String(sessionId), rating: 4, comment: 'ok' });
    assert.equal(res.code, 404);
});

// Change the authenticated account to test who is allowed to review this booking.
test('rejects another student\'s session', async () => {
    const res = await post({ sessionRequest: String(sessionId), rating: 4, comment: 'ok' }, oid());
    assert.equal(res.code, 403);
    assert.equal(created, null);
});

for (const status of ['Pending', 'Accepted', 'Rejected', 'Cancelled']) {
    // Repeat the check for each status that has not reached completion.
    test(`rejects a ${status} session`, async () => {
        booking.status = status;
        const res = await post({ sessionRequest: String(sessionId), rating: 4, comment: 'ok' });
        assert.equal(res.code, 400);
    });
}

// Remove the listing so the controller has no reliable tutor to attach to the review.
test('rejects when the listing (and so the tutor) is gone', async () => {
    booking.listing = null;
    const res = await post({ sessionRequest: String(sessionId), rating: 4, comment: 'ok' });
    assert.equal(res.code, 409);
});

for (const rating of [0, 6, 4.5, '5', null, undefined, true, NaN]) {
    // Exercise both type and range checks on the submitted stars.
    test(`rejects rating ${String(rating)}`, async () => {
        const res = await post({ sessionRequest: String(sessionId), rating, comment: 'ok' });
        assert.equal(res.code, 400);
    });
}

for (const comment of ['', '   ', '\n\t', undefined, 42, 'x'.repeat(1001)]) {
    // Supply invalid written feedback directly to the API to bypass browser validation.
    test(`rejects comment ${JSON.stringify(comment)?.slice(0, 12)}`, async () => {
        const res = await post({ sessionRequest: String(sessionId), rating: 3, comment });
        assert.equal(res.code, 400);
    });
}

// Reject malformed references before Mongoose attempts a lookup.
test('rejects an invalid session id', async () => {
    const res = await post({ sessionRequest: 'abc', rating: 3, comment: 'ok' });
    assert.equal(res.code, 400);
});

// Simulate an existing review for the same completed session.
test('rejects a second review of the same session', async () => {
    Review.exists = async () => ({ _id: oid() });
    const res = await post({ sessionRequest: String(sessionId), rating: 3, comment: 'ok' });
    assert.equal(res.code, 409);
});

// Simulate the unique index rejecting a second insert even after the initial lookup.
test('two simultaneous submissions: the database duplicate error becomes 409', async () => {
    Review.create = async () => { const e = new Error('dup'); e.code = 11000; throw e; };
    const res = await post({ sessionRequest: String(sessionId), rating: 3, comment: 'ok' });
    assert.equal(res.code, 409);
});

// Inspect the actual schema rules independently of the controller's checks.
test('the Review schema keeps sessionRequest unique and ratings whole numbers', async () => {
    assert.equal(Review.schema.path('sessionRequest').options.unique, true);
    const review = new Review({ sessionRequest: oid(), student: oid(), tutor: oid(), rating: 4.5, comment: 'x' });
    const error = review.validateSync();
    assert.ok(error.errors.rating);
    const blank = new Review({ sessionRequest: oid(), student: oid(), tutor: oid(), rating: 4, comment: '   ' });
    assert.ok(blank.validateSync().errors.comment);
});

// Compare an unauthorized edit with invalid and valid edits from the author.
test('only the author can edit, and edits are validated', async () => {
    const saved = [];
    const review = { student: studentId, rating: 3, comment: 'old', save: async () => saved.push(true) };
    Review.findById = async () => review;

    let res = makeRes();
    await controller.updateReview({ params: { id: String(oid()) }, body: { rating: 5 }, user: { id: String(oid()) } }, res);
    assert.equal(res.code, 403);

    res = makeRes();
    await controller.updateReview({ params: { id: String(oid()) }, body: { comment: '  ' }, user: { id: String(studentId) } }, res);
    assert.equal(res.code, 400);

    res = makeRes();
    await controller.updateReview({ params: { id: String(oid()) }, body: { rating: 2.5 }, user: { id: String(studentId) } }, res);
    assert.equal(res.code, 400);

    res = makeRes();
    await controller.updateReview({ params: { id: String(oid()) }, body: { rating: 5, comment: ' better ' }, user: { id: String(studentId) } }, res);
    assert.equal(res.code, 200);
    assert.equal(review.rating, 5);
    assert.equal(review.comment, 'better');
    assert.equal(saved.length, 1);
});

// Simulate deletion and check that only an authorized request reaches the removal step.
test('only the author can delete', async () => {
    let deleted = false;
    Review.findById = async () => ({ student: studentId, deleteOne: async () => { deleted = true; } });

    let res = makeRes();
    await controller.deleteReview({ params: { id: String(oid()) }, user: { id: String(oid()) } }, res);
    assert.equal(res.code, 403);
    assert.equal(deleted, false);

    res = makeRes();
    await controller.deleteReview({ params: { id: String(oid()) }, user: { id: String(studentId) } }, res);
    assert.equal(res.code, 200);
    assert.equal(deleted, true);
});

// Compare the displayed tutor summary with the review query results.
test('tutor reviews come with the average rating', async () => {
    Review.find = () => chain([{ rating: 5 }, { rating: 4 }]);
    Review.aggregate = async () => [{ _id: tutorId, average: 4.5, count: 2 }];
    const res = makeRes();
    await controller.getTutorReviews({ params: { tutorId: String(tutorId) } }, res);
    assert.equal(res.code, 200);
    assert.deepEqual(res.body.summary, { average: 4.5, count: 2 });
});

// Check that the catalog can show a tutor even before anyone has rated them.
test('rating summaries for listing cards, including tutors with no reviews', async () => {
    const other = oid();
    Review.aggregate = async () => [{ _id: tutorId, average: 4.333, count: 3 }];
    const res = makeRes();
    await controller.getTutorSummaries({ query: { tutorIds: `${tutorId},${other}` } }, res);
    assert.equal(res.code, 200);
    assert.deepEqual(res.body.summaries[String(tutorId)], { average: 4.3, count: 3 });
    assert.deepEqual(res.body.summaries[String(other)], { average: null, count: 0 });

    const bad = makeRes();
    await controller.getTutorSummaries({ query: { tutorIds: 'nope' } }, bad);
    assert.equal(bad.code, 400);
});
