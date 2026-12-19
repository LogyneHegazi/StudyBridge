
const mongoose = require('mongoose');

// The unique booking reference lets both participants open the same chat from different dashboards.
const conversationSchema = new mongoose.Schema({
    sessionRequest: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'SessionRequest',
        required: true,
        unique: true
    },
    // Keep the two user references on the conversation so each socket can be checked before joining.
    student: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    tutor: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    // When each person last opened the chat; newer messages from the other person count as unread.
    studentReadAt: { type: Date, default: null },
    tutorReadAt: { type: Date, default: null },
    // Order the inbox by recent activity without sorting every message in each chat.
    lastMessageAt: {
        type: Date,
        default: Date.now
    }
}, { timestamps: true });

module.exports = mongoose.model('Conversation', conversationSchema);

