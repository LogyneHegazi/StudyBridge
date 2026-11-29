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

router.get('/listings', protect, getAvailableListings);
router.post('/', protect, createSessionRequest);
router.get('/my-sessions', protect, getMySessions);

// Use Case 5 routes
router.patch('/:id/reschedule', protect, rescheduleSessionRequest);
router.patch('/:id/cancel', protect, cancelSessionRequest);

module.exports = router;