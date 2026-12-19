
const SessionRequest = require('../models/SessionRequest');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const notificationService = require('../services/notificationService');
const chatReadState = require('../services/chatReadState');

// Get or create a conversation for a tutoring request
// Find the chat for this booking or create it on first use. Opening it also updates read state.
const getOrCreateConversation = async (req, res) => {
    try {
        const { sessionRequestId } = req.params;
        const userId = req.user.id;

        // Populate replaces the listing ID with its document so we can identify the tutor.
        const sessionRequest = await SessionRequest.findById(sessionRequestId)
            .populate('listing');

        if (!sessionRequest || !sessionRequest.listing) {
            return res.status(404).json({
                message: 'Tutoring request not found'
            });
        }

        const studentId = sessionRequest.student.toString();
        const tutorId = sessionRequest.listing.tutor.toString();

        // Knowing a booking ID is not enough to open its private chat.
        if (userId !== studentId && userId !== tutorId) {
            return res.status(403).json({
                message: 'You are not allowed to access this conversation'
            });
        }

        // An upsert searches by booking ID and supplies both participants only on first creation.
        const conversation = await Conversation.findOneAndUpdate(
            { sessionRequest: sessionRequestId },
            {
                $setOnInsert: {
                    sessionRequest: sessionRequestId,
                    student: sessionRequest.student,
                    tutor: sessionRequest.listing.tutor
                }
            },
            { new: true, upsert: true }
        );

        // Chat counters and notification badges use different records, so opening a chat updates both.
        await chatReadState.markConversationRead(conversation, userId)
            .catch(error => console.error('Mark conversation read error:', error));

        // Opening the chat marks its "new message" notifications as read.
        await notificationService.markMessageNotificationsRead(userId, sessionRequestId)
            .catch(error => console.error('Mark message notifications read error:', error));

        return res.status(200).json({ conversation });

    } catch (error) {
        console.error('Get conversation error:', error);
        return res.status(500).json({
            message: 'Failed to get conversation'
        });
    }
};

// Get conversation messages
// Check membership before returning the chat history with sender names.
const getConversationMessages = async (req, res) => {
    try {
        const { conversationId } = req.params;
        const userId = req.user.id;

        const conversation = await Conversation.findById(conversationId);

        if (!conversation) {
            return res.status(404).json({
                message: 'Conversation not found'
            });
        }

        if (
            conversation.student.toString() !== userId &&
            conversation.tutor.toString() !== userId
        ) {
            return res.status(403).json({
                message: 'You are not allowed to access these messages'
            });
        }

        // Fetch only messages from the authorized room and attach the name used in each bubble.
        const messages = await Message.find({
            conversation: conversationId
        })
            .populate('sender', 'name')
            .sort({ createdAt: 1 });

        return res.status(200).json({ messages });

    } catch (error) {
        console.error('Get messages error:', error);
        return res.status(500).json({
            message: 'Failed to get messages'
        });
    }
};

// List my conversations (only ones with messages) with the other person, last message and unread count
// Build the inbox from bookings where this user is either participant.
const listConversations = async (req, res) => {
    try {
        const userId = req.user.id;
        // The same person may teach one session and study in another. Include both roles.
        const conversations = await Conversation.find({ $or: [{ student: userId }, { tutor: userId }] })
            .sort({ lastMessageAt: -1 })
            .limit(100)
            .populate('student', 'name')
            .populate('tutor', 'name')
            .populate({
                path: 'sessionRequest',
                select: 'status scheduledAt listing',
                populate: { path: 'listing', select: 'title subject' }
            })
            .lean();

        const unread = await chatReadState.unreadCounts(conversations, userId);

        // Fetch each preview in parallel and leave empty chats out of the inbox.
        const rows = (await Promise.all(conversations.map(async conversation => {
            const last = await Message.findOne({ conversation: conversation._id })
                .sort({ createdAt: -1 }).select('content sender createdAt').lean();
            if (!last || !conversation.sessionRequest) return null;
            const isTutor = String(conversation.tutor?._id) === userId;
            const other = isTutor ? conversation.student : conversation.tutor;
            return {
                conversationId: conversation._id,
                sessionRequestId: conversation.sessionRequest._id,
                role: isTutor ? 'tutor' : 'student',
                otherName: other?.name ?? 'Unknown user',
                listingTitle: conversation.sessionRequest.listing?.title ?? 'Tutoring session',
                status: conversation.sessionRequest.status,
                lastMessage: last.content.length > 120 ? `${last.content.slice(0, 117)}...` : last.content,
                lastFromMe: String(last.sender) === userId,
                lastMessageAt: last.createdAt,
                unreadCount: unread.get(String(conversation._id)) ?? 0
            };
        }))).filter(Boolean);

        return res.status(200).json({ conversations: rows });
    } catch (error) {
        console.error('List conversations error:', error);
        return res.status(500).json({ message: 'Failed to list conversations' });
    }
};

// Unread chat totals for the sidebar badge and the dots on request cards
// Give the navigation badges totals and a per-booking breakdown without returning message bodies.
const getUnreadSummary = async (req, res) => {
    try {
        const userId = req.user.id;
        const conversations = await Conversation.find({ $or: [{ student: userId }, { tutor: userId }] })
            .select('sessionRequest student tutor studentReadAt tutorReadAt createdAt').lean();
        // Combine the counts into a total for navigation and a lookup for individual booking cards.
        const unread = await chatReadState.unreadCounts(conversations, userId);

        const byRequest = {};
        let chats = 0;
        let messages = 0;
        for (const conversation of conversations) {
            const count = unread.get(String(conversation._id)) ?? 0;
            if (count > 0) {
                byRequest[String(conversation.sessionRequest)] = count;
                chats += 1;
                messages += count;
            }
        }
        return res.status(200).json({ chats, messages, byRequest });
    } catch (error) {
        console.error('Unread summary error:', error);
        return res.status(500).json({ message: 'Failed to get unread messages' });
    }
};

module.exports = {
    getOrCreateConversation,
    getConversationMessages,
    listConversations,
    getUnreadSummary
};

