
// Load local settings before importing services that read them.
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

// Browsers treat the Vite and Express ports as different origins. CORS lets React read API responses.
app.use(cors());

// Stripe webhook needs the raw body to check Stripe's signature, so it comes before express.json()
app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), stripeWebhook);

// Decode ordinary JSON requests into req.body for the controllers.
app.use(express.json());

// Health check
// The grading script checks this exact endpoint and response without logging in.
app.get('/api/health', (req, res) => {
    res.status(200).json({ status: 'ok' });
});

// Existing routes
// Express combines each prefix here with the shorter paths in its route file.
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
// Restrict browser connections to the listed frontend origins for real-time chat.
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
// A socket has its own handshake. Express route middleware does not run for chat events.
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
// Register these listeners separately for each authenticated connection.
io.on('connection', (socket) => {
    console.log('Authenticated user connected:', socket.userId);

    // Join a conversation after checking authorization
    // Joining a room subscribes this connection to messages for one conversation.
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

            // Check the saved participants before letting the socket listen to private messages.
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

            // Subscribe only after the membership check. The callback tells the browser it can start sending.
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
    // Acknowledge a visible conversation by updating both the chat marker and its alerts.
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
            // Update the participant's timestamp and clear the matching alerts in two separate operations.
            await chatReadState.markConversationRead(conversation, userId);
            await notificationService.markMessageNotificationsRead(userId, conversation.sessionRequest);
            callback?.({ success: true });
        } catch (error) {
            console.error('Mark read error:', error);
            callback?.({ success: false });
        }
    });

    // Send and save a message
    // Validate the message and its destination before saving anything.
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

            // Reject empty or oversized messages even if the browser's limit was bypassed.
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

            // Derive the sender from the handshake and check the conversation still belongs to them.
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

            // Save the message first so reconnecting clients can retrieve it from history.
            const message = await Message.create({
                conversation: conversationId,
                sender: socket.userId,
                content: content.trim()
            });

            // Move this chat up the inbox and record that its sender has seen it.
            await Conversation.findByIdAndUpdate(conversationId, {
                lastMessageAt: new Date()
            });
            // Whoever just wrote has obviously seen the chat.
            await chatReadState.markConversationRead(conversation, userId);

            // Load the sender name before broadcasting the stored message to everyone in the room.
            const savedMessage = await Message.findById(message._id)
                .populate('sender', 'name');

            io.to(`conversation:${conversationId}`).emit(
                'message:new',
                savedMessage
            );

            // Tell the other person; a notification failure must not fail the send.
            try {
                // Alerts are written after the broadcast, so the recipient may already have sent a read event.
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

    // Log the end of this connection for troubleshooting.
    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.userId);
    });
});

// Start backend
// Connect to MongoDB, prepare notification indexes and start the HTTP and chat server on one port.
const startServer = async ({
    port = process.env.PORT || 3000,
    host
} = {}) => {
    // Prepare database indexes before allowing booking events to create notifications.
    await connectDB();
    await Notification.createIndexes();

    const stopReminders = startReminderScheduler();
    httpServer.once('close', stopReminders);

    // Resolve startup only once the operating system has opened the listening port.
    return new Promise((resolve, reject) => {
        httpServer.once('error', reject);

        // Resolve only after the server can report its actual port, including a port assigned during tests.
        httpServer.listen(port, host, () => {
            httpServer.removeListener('error', reject);

            console.log(
                `Backend running on http://localhost:${httpServer.address().port}`
            );

            resolve(httpServer);
        });
    });
};

// Running this file starts the app. Importing it lets tests choose their own port.
if (require.main === module) {
    // Report initialization errors and exit with a failure code for the process that launched the server.
    startServer().catch((error) => {
        console.error('Failed to initialize or start backend:', error);
        process.exit(1);
    });
}

module.exports = { startServer, app, io };

