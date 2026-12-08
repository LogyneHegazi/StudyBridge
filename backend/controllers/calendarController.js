const mongoose = require('mongoose');
const User = require('../models/User');
const SessionRequest = require('../models/SessionRequest');
const calendarSyncService = require('../services/calendarSyncService');

function getFrontendRedirectBase() {
    return process.env.FRONTEND_URL || 'http://localhost:5173';
}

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

const handleGoogleCallback = async (req, res) => {
    const redirectBase = getFrontendRedirectBase();
    try {
        const { code, state, error: oauthError } = req.query;

        if (oauthError) {
            return res.redirect(`${redirectBase}/my-sessions?calendar=denied`);
        }

        if (typeof code !== 'string' || !code.trim() || typeof state !== 'string' || !state.trim()) {
            return res.redirect(`${redirectBase}/my-sessions?calendar=error`);
        }

        const userId = calendarSyncService.verifyCalendarOAuthState(state);
        const tokens = await calendarSyncService.exchangeCodeForTokens(code);
        const email = await calendarSyncService.fetchGoogleUserEmail(tokens.access_token);
        const existingUser = await User.findById(userId).select('+googleCalendar.refreshToken');

        if (!existingUser) {
            return res.redirect(`${redirectBase}/my-sessions?calendar=error`);
        }

        const refreshToken = tokens.refresh_token || existingUser.googleCalendar?.refreshToken || '';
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

        await calendarSyncService.syncUpcomingAcceptedForUser(userId);
        return res.redirect(`${redirectBase}/my-sessions?calendar=connected`);
    } catch (error) {
        console.error('Google callback error:', error);
        return res.redirect(`${redirectBase}/my-sessions?calendar=error`);
    }
};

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

const syncSessionToCalendar = async (req, res) => {
    try {
        const { sessionRequestId } = req.params;
        if (!mongoose.isObjectIdOrHexString(sessionRequestId)) {
            return res.status(400).json({ message: 'Invalid session request ID.' });
        }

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
