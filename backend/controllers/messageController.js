
const SessionRequest = require('../models/SessionRequest');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');

// Get or create a conversation for a tutoring request
const getOrCreateConversation = async (req, res) => {
    try {
        const { sessionRequestId } = req.params;
        const userId = req.user.id;

        const sessionRequest = await SessionRequest.findById(sessionRequestId)
            .populate('listing');

        if (!sessionRequest || !sessionRequest.listing) {
            return res.status(404).json({
                message: 'Tutoring request not found'
            });
        }

        const studentId = sessionRequest.student.toString();
        const tutorId = sessionRequest.listing.tutor.toString();

        if (userId !== studentId && userId !== tutorId) {
            return res.status(403).json({
                message: 'You are not allowed to access this conversation'
            });
        }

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

        return res.status(200).json({ conversation });

    } catch (error) {
        console.error('Get conversation error:', error);
        return res.status(500).json({
            message: 'Failed to get conversation'
        });
    }
};

// Get conversation messages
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

module.exports = {
    getOrCreateConversation,
    getConversationMessages
};

