
const express = require('express');
const router = express.Router();

const protect = require('../middleware/auth');

const {
    getOrCreateConversation,
    getConversationMessages,
    listConversations,
    getUnreadSummary
} = require('../controllers/messageController');

// Get or create a conversation linked to a tutoring request
router.get(
    '/request/:sessionRequestId',
    protect,
    getOrCreateConversation
);

// My inbox: conversations with last message and unread count
router.get('/conversations', protect, listConversations);

// Unread totals for badges
router.get('/unread-summary', protect, getUnreadSummary);

// Get messages inside a conversation
router.get(
    '/conversations/:conversationId',
    protect,
    getConversationMessages
);

module.exports = router;

