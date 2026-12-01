const express = require('express');
const router = express.Router();

const {
    getIncomingRequests,
    updateRequestStatus
} = require('../controllers/tutorRequestController');

const protect = require('../middleware/auth');

const {
    getAvailableListings,
    createSessionRequest,
    getMySessions
} = require('../controllers/sessionRequestController');

// Browse all available tutoring listings
router.get('/listings', protect, getAvailableListings);

// Request a tutoring session
router.post('/', protect, createSessionRequest);

// View the logged-in student's sessions
router.get('/my-sessions', protect, getMySessions);

// UC4: View incoming tutoring requests
router.get('/incoming', protect, getIncomingRequests);

// UC4: Update request status
router.patch('/:id/status', protect, updateRequestStatus);

module.exports = router;

