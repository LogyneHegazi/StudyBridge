// Use separate participant timestamps to test which messages count toward each badge.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const Message = require('../models/Message');
const { readMarker, unreadCounts } = require('../services/chatReadState');

// Create a sample MongoDB ID without inserting any data.
const oid = () => new mongoose.Types.ObjectId();
const student = oid();
const tutor = oid();

// Switch participants on the same chat to check which timestamp each one reads.
test('each person has their own read marker, falling back to creation time', () => {
    const created = new Date('2027-01-01T00:00:00Z');
    const read = new Date('2027-01-02T00:00:00Z');
    const conversation = { student, tutor, createdAt: created, tutorReadAt: read, studentReadAt: null };
    assert.deepEqual(readMarker(conversation, tutor), { field: 'tutorReadAt', since: read });
    assert.deepEqual(readMarker(conversation, student), { field: 'studentReadAt', since: created });
});

// Inspect the database filter for both a sender exclusion and a time boundary.
test('unread counts only messages from the other person after the marker', async () => {
    const original = Message.countDocuments;
    let filter;
    Message.countDocuments = async f => { filter = f; return 2; };
    try {
        const conversation = { _id: oid(), student, tutor, createdAt: new Date(0), studentReadAt: new Date('2027-01-01') };
        const counts = await unreadCounts([conversation], student);
        assert.equal(counts.get(String(conversation._id)), 2);
        assert.deepEqual(filter.sender, { $ne: student });
        assert.deepEqual(filter.createdAt, { $gt: conversation.studentReadAt });
    } finally { Message.countDocuments = original; }
});
