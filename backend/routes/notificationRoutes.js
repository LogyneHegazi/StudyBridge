const express = require('express');
const mongoose = require('mongoose');
const protect = require('../middleware/auth');
const { listNotifications, unreadCount, markRead, markAllRead } = require('../controllers/notificationController');

const router = express.Router();
router.use(protect, (req, res, next) => {
    if (!mongoose.isObjectIdOrHexString(req.user.id)) {
        return res.status(401).json({ message: 'Invalid authentication.' });
    }
    next();
});

router.get('/', listNotifications);
router.get('/unread-count', unreadCount);
router.patch('/read-all', markAllRead);
router.patch('/:id/read', markRead);

module.exports = router;
