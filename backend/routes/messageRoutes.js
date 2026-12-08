
const express = require('express');
const router = express.Router();

const protect = require('../middleware/auth');

const {
    getOrCreateConversation,
    getConversationMessages
} = require('../controllers/messageController');

// Get or create a conversation linked to a tutoring request
router.get(
    '/request/:sessionRequestId',
    protect,
    getOrCreateConversation
);

// Get messages inside a conversation
router.get(
    '/conversations/:conversationId',
    protect,
    getConversationMessages
);

module.exports = router;

