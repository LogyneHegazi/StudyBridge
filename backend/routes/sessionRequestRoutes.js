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
router.get('/listings', protect, getAvailableListings);
router.post('/', protect, createSessionRequest);
router.get('/my-sessions', protect, getMySessions);

// UC4: Tutor incoming requests management
router.get('/incoming', protect, getIncomingRequests);
router.get('/incoming-count', protect, getPendingCount);
router.patch('/:id/status', protect, updateRequestStatus);

// UC5: Student reschedule or cancel tutoring sessions
router.patch('/:id/reschedule', protect, rescheduleSessionRequest);
router.patch('/:id/cancel', protect, cancelSessionRequest);

module.exports = router;
