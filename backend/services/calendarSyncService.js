const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const SessionRequest = require('../models/SessionRequest');
const { getBookingInterval } = require('./bookingProtection');

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
const GOOGLE_CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const CALENDAR_SCOPE = [
    'https://www.googleapis.com/auth/calendar.events',
    'https://www.googleapis.com/auth/userinfo.email'
].join(' ');

function getGoogleOAuthConfig() {
    return {
        clientId: process.env.GOOGLE_CLIENT_ID || '',
        clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
        redirectUri: process.env.GOOGLE_REDIRECT_URI || ''
    };
}

function isGoogleCalendarConfigured() {
    const { clientId, clientSecret, redirectUri } = getGoogleOAuthConfig();
    return Boolean(clientId && clientSecret && redirectUri);
}

function buildDeterministicEventId(requestId, role) {
    const suffix = role === 'tutor' ? 't' : 's';
    return `sb${String(requestId).toLowerCase()}${suffix}`;
}

function createCalendarOAuthState(userId) {
    return jwt.sign(
        { userId: String(userId), purpose: 'google-calendar-oauth' },
        process.env.JWT_SECRET,
        { expiresIn: '10m' }
    );
}

function verifyCalendarOAuthState(stateToken) {
    const decoded = jwt.verify(stateToken, process.env.JWT_SECRET);
    if (decoded?.purpose !== 'google-calendar-oauth' || !mongoose.isObjectIdOrHexString(decoded.userId)) {
        throw new Error('Invalid calendar authorization state.');
    }
    return decoded.userId;
}

function buildGoogleAuthUrl(userId) {
    if (!isGoogleCalendarConfigured()) {
        throw new Error('Google Calendar integration is not configured.');
    }
    const { clientId, redirectUri } = getGoogleOAuthConfig();
    const state = createCalendarOAuthState(userId);
    const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: CALENDAR_SCOPE,
        access_type: 'offline',
        include_granted_scopes: 'true',
        prompt: 'consent',
        state
    });
    return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

async function exchangeCodeForTokens(code) {
    const { clientId, clientSecret, redirectUri } = getGoogleOAuthConfig();
    const response = await fetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            code,
            client_id: clientId,
            client_secret: clientSecret,
            redirect_uri: redirectUri,
            grant_type: 'authorization_code'
        })
    });
    const data = await response.json();
    if (!response.ok || !data.access_token) {
        throw new Error(data.error_description || data.error || 'Failed to exchange Google authorization code.');
    }
    return data;
}

async function fetchGoogleUserEmail(accessToken) {
    const response = await fetch(GOOGLE_USERINFO_URL, {
        headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (!response.ok) return '';
    const data = await response.json();
    return typeof data.email === 'string' ? data.email : '';
}

async function refreshAccessToken(user) {
    const { clientId, clientSecret } = getGoogleOAuthConfig();
    const refreshToken = user.googleCalendar?.refreshToken;
    if (!refreshToken) {
        throw new Error('Missing Google Calendar refresh token. Reconnect your calendar.');
    }
    const response = await fetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            refresh_token: refreshToken,
            grant_type: 'refresh_token'
        })
    });
    const data = await response.json();
    if (!response.ok || !data.access_token) {
        if (data.error === 'invalid_grant') {
            await User.findByIdAndUpdate(user._id, {
                $set: {
                    'googleCalendar.connected': false,
                    'googleCalendar.accessToken': '',
                    'googleCalendar.refreshToken': '',
                    'googleCalendar.tokenExpiry': null
                }
            });
        }
        throw new Error(data.error_description || data.error || 'Failed to refresh Google Calendar token.');
    }

    const tokenExpiry = new Date(Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000);
    await User.findByIdAndUpdate(user._id, {
        $set: {
            'googleCalendar.accessToken': data.access_token,
            'googleCalendar.tokenExpiry': tokenExpiry
        }
    });
    user.googleCalendar.accessToken = data.access_token;
    user.googleCalendar.tokenExpiry = tokenExpiry;
    return data.access_token;
}

async function getValidAccessToken(user) {
    const expiryMs = user.googleCalendar?.tokenExpiry ? new Date(user.googleCalendar.tokenExpiry).getTime() : 0;
    if (user.googleCalendar?.accessToken && expiryMs > Date.now() + 60_000) {
        return user.googleCalendar.accessToken;
    }
    return refreshAccessToken(user);
}

async function callGoogleCalendarApi(user, path, options = {}, retried = false) {
    const token = await getValidAccessToken(user);
    const calendarId = encodeURIComponent(user.googleCalendar?.calendarId || 'primary');
    const url = `${GOOGLE_CALENDAR_API}/calendars/${calendarId}${path}`;
    const response = await fetch(url, {
        ...options,
        headers: {
            Authorization: `Bearer ${token}`,
            ...(options.body ? { 'Content-Type': 'application/json' } : {}),
            ...options.headers
        }
    });

    if (response.status === 401 && !retried && user.googleCalendar?.refreshToken) {
        await refreshAccessToken(user);
        return callGoogleCalendarApi(user, path, options, true);
    }
    return response;
}

function buildCalendarEventPayload(booking, interval, role) {
    const titleBase = booking.listing?.title?.trim() || 'Tutoring Session';
    const subject = booking.listing?.subject?.trim() || 'Tutoring';
    const isPending = booking.status === 'Pending';
    const summaryPrefix = isPending ? '[Pending Reschedule] ' : '';
    const counterpart = role === 'tutor'
        ? `Student: ${booking.student?.name || 'StudyBridge Student'}`
        : `Tutor: ${booking.listing?.tutor?.name || 'StudyBridge Tutor'}`;

    return {
        summary: `${summaryPrefix}${titleBase} (${subject})`,
        description: [
            `StudyBridge Tutoring Session (${booking.listing?.mode || 'Online'})`,
            counterpart,
            `Status: ${booking.status}`,
            `Booking ID: ${booking._id}`
        ].join('\n'),
        start: { dateTime: interval.startsAt.toISOString(), timeZone: 'UTC' },
        end: { dateTime: interval.endsAt.toISOString(), timeZone: 'UTC' },
        status: isPending ? 'tentative' : 'confirmed'
    };
}

async function upsertCalendarEvent(user, eventId, payload) {
    const patchRes = await callGoogleCalendarApi(user, `/events/${encodeURIComponent(eventId)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload)
    });

    if (patchRes.ok) {
        const data = await patchRes.json();
        return data.id || eventId;
    }

    if (patchRes.status !== 404 && patchRes.status !== 410) {
        const errBody = await patchRes.json().catch(() => ({}));
        throw new Error(errBody?.error?.message || `Google Calendar update failed (${patchRes.status}).`);
    }

    const createRes = await callGoogleCalendarApi(user, '/events', {
        method: 'POST',
        body: JSON.stringify({ id: eventId, ...payload })
    });

    if (createRes.ok) {
        const data = await createRes.json();
        return data.id || eventId;
    }

    if (createRes.status === 409) {
        const retryPatch = await callGoogleCalendarApi(user, `/events/${encodeURIComponent(eventId)}`, {
            method: 'PATCH',
            body: JSON.stringify(payload)
        });
        if (retryPatch.ok) {
            const data = await retryPatch.json();
            return data.id || eventId;
        }
    }

    const errBody = await createRes.json().catch(() => ({}));
    throw new Error(errBody?.error?.message || `Google Calendar insert failed (${createRes.status}).`);
}

async function deleteCalendarEvent(user, eventId) {
    const deleteRes = await callGoogleCalendarApi(user, `/events/${encodeURIComponent(eventId)}`, {
        method: 'DELETE'
    });
    if (deleteRes.ok || deleteRes.status === 404 || deleteRes.status === 410) {
        return true;
    }
    const errBody = await deleteRes.json().catch(() => ({}));
    throw new Error(errBody?.error?.message || `Google Calendar delete failed (${deleteRes.status}).`);
}

async function syncParticipant(user, booking, role, existingEventId) {
    if (!user?.googleCalendar?.connected) {
        return { eventId: existingEventId || null, changed: false };
    }

    const deterministicId = existingEventId || buildDeterministicEventId(booking._id, role);
    const shouldRemove = booking.status === 'Cancelled' || booking.status === 'Rejected';

    if (shouldRemove) {
        if (existingEventId) {
            await deleteCalendarEvent(user, existingEventId);
        }
        return { eventId: null, changed: true };
    }

    // Create on Accepted/Completed, or update existing event when Pending after reschedule.
    if (booking.status === 'Pending' && !existingEventId) {
        return { eventId: null, changed: false };
    }

    const interval = getBookingInterval(booking);
    if (!interval) {
        return { eventId: existingEventId || null, changed: false };
    }

    const payload = buildCalendarEventPayload(booking, interval, role);
    const savedId = await upsertCalendarEvent(user, deterministicId, payload);
    return { eventId: savedId, changed: true };
}

async function syncBookingCalendar(requestId, options = {}) {
    if (!isGoogleCalendarConfigured() && !options.force) {
        return { skipped: true, reason: 'not-configured' };
    }
    if (!mongoose.isObjectIdOrHexString(requestId)) {
        return { skipped: true, reason: 'invalid-id' };
    }

    const booking = await SessionRequest.findById(requestId)
        .populate('student', 'name email googleCalendar')
        .populate({
            path: 'listing',
            select: 'title subject mode tutor availableSlots',
            populate: { path: 'tutor', select: 'name email googleCalendar' }
        });

    if (!booking) {
        return { skipped: true, reason: 'missing-booking' };
    }

    const studentUser = booking.student?._id
        ? await User.findById(booking.student._id).select('+googleCalendar.accessToken +googleCalendar.refreshToken')
        : null;
    const tutorUser = booking.listing?.tutor?._id
        ? await User.findById(booking.listing.tutor._id).select('+googleCalendar.accessToken +googleCalendar.refreshToken')
        : null;

    const currentSync = booking.calendarSync || {};
    let studentEventId = currentSync.studentEventId || null;
    let tutorEventId = currentSync.tutorEventId || null;
    const errors = [];

    if (studentUser?.googleCalendar?.connected || studentEventId) {
        try {
            const res = await syncParticipant(studentUser, booking, 'student', studentEventId);
            studentEventId = res.eventId;
        } catch (err) {
            errors.push(`student: ${err.message}`);
        }
    }

    if (tutorUser?.googleCalendar?.connected || tutorEventId) {
        try {
            const res = await syncParticipant(tutorUser, booking, 'tutor', tutorEventId);
            tutorEventId = res.eventId;
        } catch (err) {
            errors.push(`tutor: ${err.message}`);
        }
    }

    await SessionRequest.findByIdAndUpdate(booking._id, {
        $set: {
            'calendarSync.studentEventId': studentEventId,
            'calendarSync.tutorEventId': tutorEventId,
            'calendarSync.syncedVersion': booking.__v ?? 0,
            'calendarSync.syncedStatus': booking.status,
            'calendarSync.lastSyncedAt': new Date(),
            'calendarSync.lastError': errors.join('; ')
        }
    });

    return {
        synced: errors.length === 0,
        studentEventId,
        tutorEventId,
        errors
    };
}

async function syncUpcomingAcceptedForUser(userId) {
    if (!isGoogleCalendarConfigured()) return;
    const now = new Date();
    const tutorListings = await mongoose.model('TutoringListing').find({ tutor: userId }).select('_id').lean();
    const listingIds = tutorListings.map((l) => l._id);

    const bookings = await SessionRequest.find({
        status: 'Accepted',
        scheduledAt: { $gt: now },
        $or: [
            { student: userId },
            ...(listingIds.length > 0 ? [{ listing: { $in: listingIds } }] : [])
        ]
    }).select('_id').lean();

    for (const booking of bookings) {
        await syncBookingCalendar(booking._id).catch(() => {});
    }
}

module.exports = {
    buildCalendarEventPayload,
    buildDeterministicEventId,
    buildGoogleAuthUrl,
    createCalendarOAuthState,
    exchangeCodeForTokens,
    fetchGoogleUserEmail,
    isGoogleCalendarConfigured,
    refreshAccessToken,
    syncBookingCalendar,
    syncUpcomingAcceptedForUser,
    verifyCalendarOAuthState
};
