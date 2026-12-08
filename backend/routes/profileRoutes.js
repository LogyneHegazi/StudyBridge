const express = require('express');
const { getMyProfile, updateMyProfile, getTutorProfile } = require('../controllers/profileController');
const protect = require('../middleware/auth');

const router = express.Router();

// "/me" must come before "/:id", otherwise "me" would be read as an id
router.get('/me', protect, getMyProfile);
router.put('/me', protect, updateMyProfile);
router.get('/:id', protect, getTutorProfile);

module.exports = router;
