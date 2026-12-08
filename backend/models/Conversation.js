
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
    lastMessageAt: {
        type: Date,
        default: Date.now
    }
}, { timestamps: true });

module.exports = mongoose.model('Conversation', conversationSchema);

