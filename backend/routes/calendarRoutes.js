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

// GET /api/calendar/status requires a login. Tell My Sessions whether Google is configured and whether this account has connected it.
router.get('/status', protect, getCalendarStatus);
// GET /api/calendar/google/auth-url requires a login. Start the Google consent flow for the user identified by the login token.
router.get('/google/auth-url', protect, getGoogleAuthUrl);
// GET /api/calendar/google/callback is accessible without a login. Finish the browser round trip. The signed state identifies the account that started it.
router.get('/google/callback', handleGoogleCallback);
// DELETE /api/calendar/google/disconnect requires a login. Remove the saved Google connection so later booking changes skip this calendar.
router.delete('/google/disconnect', protect, disconnectGoogleCalendar);
// POST /api/calendar/sync/:sessionRequestId requires a login. Check the caller is a participant before asking the calendar service to update this booking.
router.post('/sync/:sessionRequestId', protect, syncSessionToCalendar);

module.exports = router;
