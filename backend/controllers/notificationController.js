const mongoose = require('mongoose');
const { Notification } = require('../models/Notification');

// Match only this recipient's alerts that have no read time yet.
const unread = recipient => ({ recipient, readAt: null });

// Return one page of alerts, newest first. The last visible ID tells React where to resume.
async function listNotifications(req, res) {
    const { before, limit = '20' } = req.query;
    // Validate the page size and cursor before using them in a database query.
    if (typeof limit !== 'string' || !/^(?:[1-9]|[1-4][0-9]|50)$/.test(limit) ||
        (before !== undefined && !mongoose.isObjectIdOrHexString(before))) {
        return res.status(400).json({ message: 'Use a limit from 1 to 50 and a valid before notification ID.' });
    }

    try {
        const filter = { recipient: req.user.id };
        if (before !== undefined) {
            // Locate the previous page's last item within this user's alerts.
            const anchor = await Notification.findOne({ ...filter, _id: before }).select('createdAt').lean();
            if (!anchor) {
                return res.status(404).json({ message: 'Notification cursor not found.' });
            }
            // Break ties by ID when several alerts have the same creation time.
            filter.$or = [
                { createdAt: { $lt: anchor.createdAt } },
                { createdAt: anchor.createdAt, _id: { $lt: anchor._id } }
            ];
        }
        const size = Number(limit);
        // Request one extra row to detect another page without counting the entire inbox.
        const rows = await Notification.find(filter).select('-eventKey -recipient')
            .sort({ createdAt: -1, _id: -1 }).limit(size + 1).lean();
        const notifications = rows.slice(0, size);
        return res.status(200).json({
            notifications,
            nextCursor: rows.length > size ? notifications.at(-1)._id : null
        });
    } catch {
        return res.status(500).json({ message: 'Failed to retrieve notifications.' });
    }
}

// Count unread alerts on the server so the badge includes pages the browser has not loaded.
async function unreadCount(req, res) {
    try {
        const count = await Notification.countDocuments(unread(req.user.id));
        return res.status(200).json({ unreadCount: count });
    } catch {
        return res.status(500).json({ message: 'Failed to count unread notifications.' });
    }
}

// Record the first read time for one alert belonging to the caller.
async function markRead(req, res) {
    const id = req.params.id;
    if (!mongoose.isObjectIdOrHexString(id)) {
        return res.status(400).json({ message: 'Invalid notification ID.' });
    }

    try {
        // Include the recipient in the update so an alert ID cannot grant access to another user's record.
        const filter = { _id: id, recipient: req.user.id };
        const updated = await Notification.findOneAndUpdate(
            { ...filter, readAt: null }, { $set: { readAt: new Date() } },
            { returnDocument: 'after' }
        ).select('readAt').lean();
        // If it was already read, return the original timestamp so repeating the request is safe.
        const notification = updated ?? await Notification.findOne(filter).select('readAt').lean();
        if (!notification) {
            return res.status(404).json({ message: 'Notification not found.' });
        }
        return res.status(200).json({ notification });
    } catch {
        return res.status(500).json({ message: 'Failed to mark the notification as read.' });
    }
}

// Update all of this user's unread alerts in one database operation.
async function markAllRead(req, res) {
    try {
        const result = await Notification.updateMany(unread(req.user.id), { $set: { readAt: new Date() } });
        return res.status(200).json({ updatedCount: result.modifiedCount });
    } catch {
        return res.status(500).json({ message: 'Failed to mark notifications as read.' });
    }
}

module.exports = { listNotifications, unreadCount, markRead, markAllRead };
