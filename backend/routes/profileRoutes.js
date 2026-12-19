const express = require('express');
const { getMyProfile, updateMyProfile, getTutorProfile } = require('../controllers/profileController');
const protect = require('../middleware/auth');

const router = express.Router();

// "/me" must come before "/:id", otherwise "me" would be read as an id
// GET /api/profiles/me requires a login. Load private account details for the owner to edit.
router.get('/me', protect, getMyProfile);
// PUT /api/profiles/me requires a login. Validate the editable fields and use the login ID to choose which profile changes.
router.put('/me', protect, updateMyProfile);
// GET /api/profiles/:id requires a login. Build a student-facing profile with teaching details and listings, keeping private fields out.
router.get('/:id', protect, getTutorProfile);

module.exports = router;
