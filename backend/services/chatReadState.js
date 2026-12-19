const Conversation = require('../models/Conversation');
const Message = require('../models/Message');

// Which read marker belongs to this person in this conversation.
// Choose the student's or tutor's read time so opening a chat affects only that participant.
function readMarker(conversation, userId) {
    const isTutor = String(conversation.tutor?._id ?? conversation.tutor) === String(userId);
    const field = isTutor ? 'tutorReadAt' : 'studentReadAt';
    // Chats opened before read tracking existed start as read, not as a pile of unread history.
    const since = conversation[field] ?? conversation.createdAt ?? new Date(0);
    return { field, since };
}

// Count messages from the other person that arrived after I last opened each chat.
// Count messages from the other person after each conversation's read time.
async function unreadCounts(conversations, userId) {
    const counts = new Map();
    // Count each chat independently and store its result by ID so callers can match it to an inbox row.
    await Promise.all(conversations.map(async conversation => {
        const { since } = readMarker(conversation, userId);
        const count = await Message.countDocuments({
            conversation: conversation._id,
            sender: { $ne: userId },
            createdAt: { $gt: since }
        });
        counts.set(String(conversation._id), count);
    }));
    return counts;
}

// Record the time for this participant without changing the other person's marker.
function markConversationRead(conversation, userId) {
    const { field } = readMarker(conversation, userId);
    return Conversation.updateOne({ _id: conversation._id }, { $set: { [field]: new Date() } });
}

module.exports = { readMarker, unreadCounts, markConversationRead };
