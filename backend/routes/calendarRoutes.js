const express = require('express');
const router = express.Router();
const protect = require('../middleware/auth');
const {
    disconnectGoogleCalendar,
    getCalendarStatus,
    getGoogleAuthUrl,
    handleGoogleCallback,
    syncSessionToCalendar
} = require('../controllers/calendarController');

router.get('/status', protect, getCalendarStatus);
router.get('/google/auth-url', protect, getGoogleAuthUrl);
router.get('/google/callback', handleGoogleCallback);
router.delete('/google/disconnect', protect, disconnectGoogleCalendar);
router.post('/sync/:sessionRequestId', protect, syncSessionToCalendar);

module.exports = router;
