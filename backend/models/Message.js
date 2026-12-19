
const mongoose = require('mongoose');

// Each message belongs to one conversation and points to the user who sent it.
const messageSchema = new mongoose.Schema({
    conversation: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Conversation',
        required: true
    },
    sender: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    // Trim the text and enforce the same size limit as the chat input.
    content: {
        type: String,
        required: true,
        trim: true,
        maxlength: 2000
    }
}, { timestamps: true });

module.exports = mongoose.model('Message', messageSchema);

