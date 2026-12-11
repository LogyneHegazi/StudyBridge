
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const http = require('http');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');

const connectDB = require('./db');

const authRoutes = require('./routes/authRoutes');
const reviewRoutes = require('./routes/reviewRoutes');
const tutoringListingRoutes = require('./routes/tutoringListingRoutes');
const sessionRequestRoutes = require('./routes/sessionRequestRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const messageRoutes = require('./routes/messageRoutes');
const profileRoutes = require('./routes/profileRoutes');
const calendarRoutes = require('./routes/calendarRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const { stripeWebhook } = require('./controllers/paymentController');
const { startReminderScheduler } = require('./services/reminderService');

const { Notification } = require('./models/Notification');
const notificationService = require('./services/notificationService');
const chatReadState = require('./services/chatReadState');
const Conversation = require('./models/Conversation');
const Message = require('./models/Message');

const app = express();

app.use(cors());

// Stripe webhook needs the raw body to check Stripe's signature, so it comes before express.json()
app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), stripeWebhook);

app.use(express.json());

// Health check
app.get('/api/health', (req, res) => {
    res.status(200).json({ status: 'ok' });
});

// Existing routes
app.use('/api/auth', authRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/listings', tutoringListingRoutes);
app.use('/api/session-requests', sessionRequestRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/profiles', profileRoutes);
app.use('/api/calendar', calendarRoutes);
app.use('/api/payments', paymentRoutes);

// HTTP server
const httpServer = http.createServer(app);

// Socket.IO server
const allowedOrigins = [
    'http://localhost:5173',
    'http://localhost:5174',
    process.env.FRONTEND_URL
].filter(Boolean);

const io = new Server(httpServer, {
    cors: {
        origin: allowedOrigins,
        methods: ['GET', 'POST']
    }
});

app.set('io', io);

// Authenticate Socket.IO connections
io.use((socket, next) => {
    try {
        const token = socket.handshake.auth?.token;

        if (!token) {
            return next(new Error('Authentication required'));
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        socket.userId = decoded.id;

        next();
    } catch (error) {
        next(new Error('Invalid or expired token'));
    }
});

// Real-time messaging
io.on('connection', (socket) => {
    console.log('Authenticated user connected:', socket.userId);

    // Join a conversation after checking authorization
    socket.on('conversation:join', async (conversationId, callback) => {
        try {
            if (
                typeof conversationId !== 'string' ||
                !/^[0-9a-fA-F]{24}$/.test(conversationId)
            ) {
                return callback?.({
                    success: false,
                    message: 'Invalid conversation ID'
                });
            }

            const conversation = await Conversation.findById(conversationId);

            if (!conversation) {
                return callback?.({
                    success: false,
                    message: 'Conversation not found'
                });
            }

            const userId = socket.userId.toString();

            const isParticipant =
                conversation.student.toString() === userId ||
                conversation.tutor.toString() === userId;

            if (!isParticipant) {
                return callback?.({
                    success: false,
                    message: 'Access denied'
                });
            }

            socket.join(`conversation:${conversationId}`);

            callback?.({ success: true });
        } catch (error) {
            console.error('Join conversation error:', error);

            callback?.({
                success: false,
                message: 'Could not join conversation'
            });
        }
    });

    // The person with the chat open has seen the latest messages
    socket.on('conversation:read', async (conversationId, callback) => {
        try {
            if (typeof conversationId !== 'string' || !/^[0-9a-fA-F]{24}$/.test(conversationId) ||
                !socket.rooms.has(`conversation:${conversationId}`)) {
                return callback?.({ success: false });
            }
            const conversation = await Conversation.findById(conversationId);
            const userId = socket.userId.toString();
            if (!conversation || (conversation.student.toString() !== userId && conversation.tutor.toString() !== userId)) {
                return callback?.({ success: false });
            }
            await chatReadState.markConversationRead(conversation, userId);
            await notificationService.markMessageNotificationsRead(userId, conversation.sessionRequest);
            callback?.({ success: true });
        } catch (error) {
            console.error('Mark read error:', error);
            callback?.({ success: false });
        }
    });

    // Send and save a message
    socket.on('message:send', async (data, callback) => {
        try {
            const { conversationId, content } = data || {};

            if (
                typeof conversationId !== 'string' ||
                !/^[0-9a-fA-F]{24}$/.test(conversationId)
            ) {
                return callback?.({
                    success: false,
                    message: 'Invalid conversation ID'
                });
            }

            if (
                typeof content !== 'string' ||
                !content.trim() ||
                content.trim().length > 2000
            ) {
                return callback?.({
                    success: false,
                    message: 'Message must contain 1–2000 characters'
                });
            }

            const conversation = await Conversation.findById(conversationId);

            if (!conversation) {
                return callback?.({
                    success: false,
                    message: 'Conversation not found'
                });
            }

            const userId = socket.userId.toString();

            const isParticipant =
                conversation.student.toString() === userId ||
                conversation.tutor.toString() === userId;

            if (!isParticipant) {
                return callback?.({
                    success: false,
                    message: 'Access denied'
                });
            }

            // Require the sender to join the authorized room first
            if (!socket.rooms.has(`conversation:${conversationId}`)) {
                return callback?.({
                    success: false,
                    message: 'Join the conversation first'
                });
            }

            const message = await Message.create({
                conversation: conversationId,
                sender: socket.userId,
                content: content.trim()
            });

            await Conversation.findByIdAndUpdate(conversationId, {
                lastMessageAt: new Date()
            });
            // Whoever just wrote has obviously seen the chat.
            await chatReadState.markConversationRead(conversation, userId);

            const savedMessage = await Message.findById(message._id)
                .populate('sender', 'name');

            io.to(`conversation:${conversationId}`).emit(
                'message:new',
                savedMessage
            );

            // Tell the other person; a notification failure must not fail the send.
            try {
                await notificationService.notifyNewMessage({
                    conversation,
                    senderId: socket.userId,
                    content: savedMessage.content
                });
            } catch (notifyError) {
                console.error('Message notification error:', notifyError);
            }

            callback?.({
                success: true,
                message: savedMessage
            });
        } catch (error) {
            console.error('Send message error:', error);

            callback?.({
                success: false,
                message: 'Could not send message'
            });
        }
    });

    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.userId);
    });
});

// Start backend
const startServer = async ({
    port = process.env.PORT || 3000,
    host
} = {}) => {
    await connectDB();
    await Notification.createIndexes();

    const stopReminders = startReminderScheduler();
    httpServer.once('close', stopReminders);

    return new Promise((resolve, reject) => {
        httpServer.once('error', reject);

        httpServer.listen(port, host, () => {
            httpServer.removeListener('error', reject);

            console.log(
                `Backend running on http://localhost:${httpServer.address().port}`
            );

            resolve(httpServer);
        });
    });
};

if (require.main === module) {
    startServer().catch((error) => {
        console.error('Failed to initialize or start backend:', error);
        process.exit(1);
    });
}

module.exports = { startServer, app, io };

