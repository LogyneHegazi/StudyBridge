
const mongoose = require('mongoose');

const conversationSchema = new mongoose.Schema({
    sessionRequest: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'SessionRequest',
        required: true,
        unique: true
    },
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
    lastMessageAt: {
        type: Date,
        default: Date.now
    }
}, { timestamps: true });

module.exports = mongoose.model('Conversation', conversationSchema);

