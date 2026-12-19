const express = require('express');
const { register, login, getMe } = require('../controllers/authController');
const protect = require('../middleware/auth');

const router = express.Router();

// POST /api/auth/register is accessible without a login. Validate the form, store a password hash and return a token so React can sign in immediately.
router.post('/register', register);
// POST /api/auth/login is accessible without a login. Look up the normalized email and compare the submitted password with the stored hash.
router.post('/login', login);
// GET /api/auth/me requires a login. Fetch the account named by the verified token so React can restore the current user.
router.get('/me', protect, getMe);

module.exports = router;