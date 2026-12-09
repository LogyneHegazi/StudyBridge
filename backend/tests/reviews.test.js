// UC6 (Mira): verified post-session reviews.
// Run with: node --test tests/reviews.test.js
const assert = require('node:assert/strict');
const { test, beforeEach } = require('node:test');
const mongoose = require('mongoose');
const Review = require('../models/Review');
const SessionRequest = require('../models/SessionRequest');
const controller = require('../controllers/reviewController');

const oid = () => new mongoose.Types.ObjectId();
const studentId = oid();
const tutorId = oid();
const sessionId = oid();

function makeRes() {
    return {
        status(code) { this.code = code; return this; },
        json(body) { this.body = body; return this; }
    };
}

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

beforeEach(() => {
    booking = { _id: sessionId, student: studentId, status: 'Completed', listing: { _id: oid(), tutor: tutorId } };
    created = null;
    SessionRequest.findById = () => chain(booking);
    Review.exists = async () => null;
    Review.create = async doc => { created = doc; return { _id: oid(), ...doc }; };
});

const post = (body, user = studentId) => {
    const res = makeRes();
    return controller.createReview({ body, user: { id: String(user) } }, res).then(() => res);
};

test('creates a review for a completed own session, tutor taken from the listing', async () => {
    const fakeTutor = oid();
    const res = await post({ sessionRequest: String(sessionId), tutor: String(fakeTutor), student: String(oid()), rating: 5, comment: '  Great help  ' });
    assert.equal(res.code, 201);
    assert.equal(String(created.tutor), String(tutorId));
    assert.equal(String(created.student), String(studentId));
    assert.equal(created.comment, 'Great help');
});

test('rejects a missing session', async () => {
    booking = null;
    const res = await post({ sessionRequest: String(sessionId), rating: 4, comment: 'ok' });
    assert.equal(res.code, 404);
});

test('rejects another student\'s session', async () => {
    const res = await post({ sessionRequest: String(sessionId), rating: 4, comment: 'ok' }, oid());
    assert.equal(res.code, 403);
    assert.equal(created, null);
});

for (const status of ['Pending', 'Accepted', 'Rejected', 'Cancelled']) {
    test(`rejects a ${status} session`, async () => {
        booking.status = status;
        const res = await post({ sessionRequest: String(sessionId), rating: 4, comment: 'ok' });
        assert.equal(res.code, 400);
    });
}

test('rejects when the listing (and so the tutor) is gone', async () => {
    booking.listing = null;
    const res = await post({ sessionRequest: String(sessionId), rating: 4, comment: 'ok' });
    assert.equal(res.code, 409);
});

for (const rating of [0, 6, 4.5, '5', null, undefined, true, NaN]) {
    test(`rejects rating ${String(rating)}`, async () => {
        const res = await post({ sessionRequest: String(sessionId), rating, comment: 'ok' });
        assert.equal(res.code, 400);
    });
}

for (const comment of ['', '   ', '\n\t', undefined, 42, 'x'.repeat(1001)]) {
    test(`rejects comment ${JSON.stringify(comment)?.slice(0, 12)}`, async () => {
        const res = await post({ sessionRequest: String(sessionId), rating: 3, comment });
        assert.equal(res.code, 400);
    });
}

test('rejects an invalid session id', async () => {
    const res = await post({ sessionRequest: 'abc', rating: 3, comment: 'ok' });
    assert.equal(res.code, 400);
});

test('rejects a second review of the same session', async () => {
    Review.exists = async () => ({ _id: oid() });
    const res = await post({ sessionRequest: String(sessionId), rating: 3, comment: 'ok' });
    assert.equal(res.code, 409);
});

test('two simultaneous submissions: the database duplicate error becomes 409', async () => {
    Review.create = async () => { const e = new Error('dup'); e.code = 11000; throw e; };
    const res = await post({ sessionRequest: String(sessionId), rating: 3, comment: 'ok' });
    assert.equal(res.code, 409);
});

test('the Review schema keeps sessionRequest unique and ratings whole numbers', async () => {
    assert.equal(Review.schema.path('sessionRequest').options.unique, true);
    const review = new Review({ sessionRequest: oid(), student: oid(), tutor: oid(), rating: 4.5, comment: 'x' });
    const error = review.validateSync();
    assert.ok(error.errors.rating);
    const blank = new Review({ sessionRequest: oid(), student: oid(), tutor: oid(), rating: 4, comment: '   ' });
    assert.ok(blank.validateSync().errors.comment);
});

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

test('tutor reviews come with the average rating', async () => {
    Review.find = () => chain([{ rating: 5 }, { rating: 4 }]);
    Review.aggregate = async () => [{ _id: tutorId, average: 4.5, count: 2 }];
    const res = makeRes();
    await controller.getTutorReviews({ params: { tutorId: String(tutorId) } }, res);
    assert.equal(res.code, 200);
    assert.deepEqual(res.body.summary, { average: 4.5, count: 2 });
});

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
