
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
// GET /api/messages/request/:sessionRequestId requires a login. Find the chat for this booking or create it on first use. Opening it also updates read state.
router.get(
    '/request/:sessionRequestId',
    protect,
    getOrCreateConversation
);

// My inbox: conversations with last message and unread count
// GET /api/messages/conversations requires a login. Build the inbox from bookings where this user is either participant.
router.get('/conversations', protect, listConversations);

// Unread totals for badges
// GET /api/messages/unread-summary requires a login. Give the navigation badges totals and a per-booking breakdown without returning message bodies.
router.get('/unread-summary', protect, getUnreadSummary);

// Get messages inside a conversation
// GET /api/messages/conversations/:conversationId requires a login. Check membership before returning the chat history with sender names.
router.get(
    '/conversations/:conversationId',
    protect,
    getConversationMessages
);

module.exports = router;

