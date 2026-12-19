const mongoose = require('mongoose');
const User = require('../models/User');
const SessionRequest = require('../models/SessionRequest');
const calendarSyncService = require('../services/calendarSyncService');

// Choose where Google should send the browser back to the React app after authorization.
function getFrontendRedirectBase() {
    return process.env.FRONTEND_URL || 'http://localhost:5173';
}

// Tell My Sessions whether Google is configured and whether this account has connected it.
const getCalendarStatus = async (req, res) => {
    try {
        const user = await User.findById(req.user.id).select('googleCalendar').lean();
        if (!user) {
            return res.status(401).json({ message: 'Not logged in' });
        }

        res.status(200).json({
            configured: calendarSyncService.isGoogleCalendarConfigured(),
            connected: Boolean(user.googleCalendar?.connected),
            email: user.googleCalendar?.email || ''
        });
    } catch (error) {
        console.error('Calendar status error:', error);
        res.status(500).json({ message: 'Failed to retrieve calendar connection status.' });
    }
};

// Start the Google consent flow for the user identified by the login token.
const getGoogleAuthUrl = async (req, res) => {
    try {
        if (!calendarSyncService.isGoogleCalendarConfigured()) {
            return res.status(503).json({
                message: 'Google Calendar synchronization is not configured on the server.'
            });
        }

        const url = calendarSyncService.buildGoogleAuthUrl(req.user.id);
        res.status(200).json({ url });
    } catch (error) {
        console.error('Google auth URL error:', error);
        res.status(500).json({ message: 'Could not start Google Calendar authorization.' });
    }
};

// Finish the browser round trip. The signed state identifies the account that started it.
const handleGoogleCallback = async (req, res) => {
    const redirectBase = getFrontendRedirectBase();
    try {
        const { code, state, error: oauthError } = req.query;

        // A user can decline consent, so handle Google's error before expecting a code.
        if (oauthError) {
            return res.redirect(`${redirectBase}/my-sessions?calendar=denied`);
        }

        if (typeof code !== 'string' || !code.trim() || typeof state !== 'string' || !state.trim()) {
            return res.redirect(`${redirectBase}/my-sessions?calendar=error`);
        }

        // Verify the signed account reference before exchanging the temporary Google code.
        const userId = calendarSyncService.verifyCalendarOAuthState(state);
        const tokens = await calendarSyncService.exchangeCodeForTokens(code);
        const email = await calendarSyncService.fetchGoogleUserEmail(tokens.access_token);
        const existingUser = await User.findById(userId).select('+googleCalendar.refreshToken');

        if (!existingUser) {
            return res.redirect(`${redirectBase}/my-sessions?calendar=error`);
        }

        const refreshToken = tokens.refresh_token || existingUser.googleCalendar?.refreshToken || '';
        // Turn the lifetime in seconds into an expiry date that later requests can check.
        const tokenExpiry = new Date(Date.now() + Math.max(60, Number(tokens.expires_in) || 3600) * 1000);

        await User.findByIdAndUpdate(userId, {
            $set: {
                'googleCalendar.connected': true,
                'googleCalendar.email': email || existingUser.googleCalendar?.email || '',
                'googleCalendar.calendarId': 'primary',
                'googleCalendar.accessToken': tokens.access_token,
                'googleCalendar.refreshToken': refreshToken,
                'googleCalendar.tokenExpiry': tokenExpiry
            }
        });

        // Import existing upcoming bookings after saving access for this user.
        await calendarSyncService.syncUpcomingAcceptedForUser(userId);
        return res.redirect(`${redirectBase}/my-sessions?calendar=connected`);
    } catch (error) {
        console.error('Google callback error:', error);
        return res.redirect(`${redirectBase}/my-sessions?calendar=error`);
    }
};

// Remove the saved Google connection so later booking changes skip this calendar.
const disconnectGoogleCalendar = async (req, res) => {
    try {
        await User.findByIdAndUpdate(req.user.id, {
            $set: {
                'googleCalendar.connected': false,
                'googleCalendar.email': '',
                'googleCalendar.accessToken': '',
                'googleCalendar.refreshToken': '',
                'googleCalendar.tokenExpiry': null
            }
        });

        res.status(200).json({ message: 'Google Calendar disconnected.' });
    } catch (error) {
        console.error('Disconnect Google Calendar error:', error);
        res.status(500).json({ message: 'Failed to disconnect Google Calendar.' });
    }
};

// Check the caller is a participant before asking the calendar service to update this booking.
const syncSessionToCalendar = async (req, res) => {
    try {
        const { sessionRequestId } = req.params;
        if (!mongoose.isObjectIdOrHexString(sessionRequestId)) {
            return res.status(400).json({ message: 'Invalid session request ID.' });
        }

        // Follow the listing reference to check the tutor as well as the student.
        const booking = await SessionRequest.findById(sessionRequestId)
            .populate('listing', 'tutor')
            .lean();

        if (!booking) {
            return res.status(404).json({ message: 'Session request not found.' });
        }

        const isParticipant =
            String(booking.student) === req.user.id ||
            (booking.listing?.tutor && String(booking.listing.tutor) === req.user.id);

        if (!isParticipant) {
            return res.status(403).json({ message: 'Not authorized to synchronize this session.' });
        }

        if (!calendarSyncService.isGoogleCalendarConfigured()) {
            return res.status(503).json({
                message: 'Google Calendar synchronization is not configured on the server.'
            });
        }

        // Report synchronization problems separately from whether the booking itself exists.
        const result = await calendarSyncService.syncBookingCalendar(sessionRequestId);
        if (!result.synced && result.errors?.length) {
            return res.status(502).json({
                message: 'Calendar synchronization failed. Please check your Google Calendar connection.',
                result
            });
        }

        res.status(200).json({
            message: 'Session synchronized with Google Calendar.',
            result
        });
    } catch (error) {
        console.error('Manual calendar sync error:', error);
        res.status(500).json({ message: 'Failed to synchronize session with Google Calendar.' });
    }
};

module.exports = {
    disconnectGoogleCalendar,
    getCalendarStatus,
    getGoogleAuthUrl,
    handleGoogleCallback,
    syncSessionToCalendar
};
