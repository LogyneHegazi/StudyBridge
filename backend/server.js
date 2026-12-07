
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const connectDB = require('./db');

const authRoutes = require('./routes/authRoutes');
const reviewRoutes = require('./routes/reviewRoutes');
const tutoringListingRoutes = require('./routes/tutoringListingRoutes');
const sessionRequestRoutes = require('./routes/sessionRequestRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const { Notification } = require('./models/Notification');
const app = express(); 

app.use(cors());
app.use(express.json());

// Health check
app.get('/api/health', (req, res) => {
    res.status(200).json({ status: 'ok' });
});

// Authentication routes
app.use('/api/auth', authRoutes);
app.use('/api/reviews', reviewRoutes);

// Tutoring listing routes
app.use('/api/listings', tutoringListingRoutes);
// Session request routes
app.use('/api/session-requests', sessionRequestRoutes);
app.use('/api/notifications', notificationRoutes);
const startServer = async ({ port = process.env.PORT || 3000, host } = {}) => {
    await connectDB();
    await Notification.createIndexes();
    return new Promise((resolve, reject) => {
        const server = app.listen(port, host, () => {
            server.removeListener('error', reject);
            resolve(server);
        });
        server.once('error', reject);
    });
};

if (require.main === module) {
    startServer()
        .then(server => console.log(`Backend running on http://localhost:${server.address().port}`))
        .catch(() => {
            console.error('Failed to initialize or start the backend.');
            process.exit(1);
        });
}

module.exports = { startServer };
 
