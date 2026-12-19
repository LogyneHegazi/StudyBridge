const express = require('express');
const router = express.Router();

const protect = require('../middleware/auth');

const {
    getAvailableListings,
    createSessionRequest,
    getMySessions,
    rescheduleSessionRequest,
    cancelSessionRequest
} = require('../controllers/sessionRequestController');

const {
    getIncomingRequests,
    getPendingCount,
    updateRequestStatus
} = require('../controllers/tutorRequestController');

// UC3: Browse available tutoring listings and manage student session requests
// GET /api/session-requests/listings requires a login. Build the catalog from active listings and hide past or reserved times.
router.get('/listings', protect, getAvailableListings);
// POST /api/session-requests requires a login. Turn a student's chosen slot into a pending booking and notify the tutor in the same transaction.
router.post('/', protect, createSessionRequest);
// GET /api/session-requests/my-sessions requires a login. Load this student's bookings and the availability information needed by the reschedule form.
router.get('/my-sessions', protect, getMySessions);

// UC4: Tutor incoming requests management
// GET /api/session-requests/incoming requires a login. Find bookings through the tutor's own listings so another tutor's requests stay private.
router.get('/incoming', protect, getIncomingRequests);
// GET /api/session-requests/incoming-count requires a login. Count only requests awaiting this tutor's decision for the navigation badge.
router.get('/incoming-count', protect, getPendingCount);
// PATCH /api/session-requests/:id/status requires a login. Validate the tutor's proposed action, commit it and then coordinate calendar and refund work.
router.patch('/:id/status', protect, updateRequestStatus);

// UC5: Student reschedule or cancel tutoring sessions
// PATCH /api/session-requests/:id/reschedule requires a login. Change the time on the existing request. The tutor must approve the new time again.
router.patch('/:id/reschedule', protect, rescheduleSessionRequest);
// PATCH /api/session-requests/:id/cancel requires a login. Close an upcoming booking while retaining its history for both participants.
router.patch('/:id/cancel', protect, cancelSessionRequest);

module.exports = router;
