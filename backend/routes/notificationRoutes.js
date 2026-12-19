const express = require('express');
const mongoose = require('mongoose');
const protect = require('../middleware/auth');
const { listNotifications, unreadCount, markRead, markAllRead } = require('../controllers/notificationController');

const router = express.Router();
// Apply authentication once for every route below, then check the account ID before querying the inbox.
router.use(protect, (req, res, next) => {
    if (!mongoose.isObjectIdOrHexString(req.user.id)) {
        return res.status(401).json({ message: 'Invalid authentication.' });
    }
    next();
});

// GET /api/notifications requires a login. Return one page of alerts, newest first. The last visible ID tells React where to resume.
router.get('/', listNotifications);
// GET /api/notifications/unread-count requires a login. Count unread alerts on the server so the badge includes pages the browser has not loaded.
router.get('/unread-count', unreadCount);
// PATCH /api/notifications/read-all requires a login. Update all of this user's unread alerts in one database operation.
router.patch('/read-all', markAllRead);
// PATCH /api/notifications/:id/read requires a login. Record the first read time for one alert belonging to the caller.
router.patch('/:id/read', markRead);

module.exports = router;
