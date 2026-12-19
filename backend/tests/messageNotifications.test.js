// Capture notification operations to check who receives the alert and what the preview contains.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const { Notification, eventTypes } = require('../models/Notification');
const SessionRequest = require('../models/SessionRequest');
const User = require('../models/User');
const { notifyNewMessage, markMessageNotificationsRead } = require('../services/notificationService');

// Create a sample MongoDB ID without inserting any data.
const oid = () => new mongoose.Types.ObjectId();
const student = oid();
const tutor = oid();
const request = oid();
const conversation = { student, tutor, sessionRequest: request };

// Temporarily replace a database dependency with a controlled test result.
function stub(object, name, value) {
    const original = object[name];
    object[name] = value;
    return () => { object[name] = original; };
}

// Prepare the sample records and substitute queries needed by this test.
function setup() {
    const calls = { deleted: null, created: null };
    const restore = [
        stub(User, 'findById', id => ({ select() { return this; }, lean: async () => ({ name: String(id) === String(tutor) ? 'Tutor Tom' : 'Student Sue' }) })),
        // Return the linked booking and title without opening a database connection.
        stub(SessionRequest, 'findById', () => ({
            select() { return this; }, populate() { return this; },
            lean: async () => ({ _id: request, __v: 3, listing: { title: 'Calculus' } })
        })),
        stub(Notification, 'deleteMany', async filter => { calls.deleted = filter; }),
        stub(Notification, 'create', async doc => { calls.created = doc; return doc; })
    ];
    // Expose the saved arguments for assertions and undo the test replacements afterward.
    return { calls, restore: () => restore.forEach(fn => fn()) };
}

// Follow a tutor reply to the student's alert and inspect the text preview.
test('a tutor reply notifies the student and replaces older unread message notices', async () => {
    const t = setup();
    try {
        await notifyNewMessage({ conversation, senderId: tutor, content: 'See you   at 5' });
        assert.equal(String(t.calls.created.recipient), String(student));
        assert.equal(t.calls.created.type, eventTypes.MESSAGE);
        assert.equal(t.calls.created.title, 'New message from Tutor Tom');
        assert.match(t.calls.created.message, /Calculus.*See you at 5/);
        assert.equal(t.calls.deleted.readAt, null);
        assert.equal(String(t.calls.deleted.recipient), String(student));
    } finally { t.restore(); }
});

// Reverse the sender to check the tutor receives a student's message.
test('a student message notifies the tutor and long text is shortened', async () => {
    const t = setup();
    try {
        await notifyNewMessage({ conversation, senderId: student, content: 'x'.repeat(500) });
        assert.equal(String(t.calls.created.recipient), String(tutor));
        assert.ok(t.calls.created.message.length < 160);
    } finally { t.restore(); }
});

// Inspect the read filter so opening one chat cannot clear another conversation's alerts.
test('opening the chat marks only the viewer message notifications as read', async () => {
    let filter;
    const restore = stub(Notification, 'updateMany', async f => { filter = f; });
    try {
        await markMessageNotificationsRead(student, request);
        assert.deepEqual(filter, { recipient: student, sessionRequest: request, type: eventTypes.MESSAGE, readAt: null });
    } finally { restore(); }
});
