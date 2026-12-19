const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

// Creates a login token that contains the user's id
// Sign the database ID for seven days so later requests can identify this account without resending a password.
const createToken = (userId) => {
  return jwt.sign({ id: userId }, process.env.JWT_SECRET, { expiresIn: '7d' });
};

// POST /api/auth/register
// Validate the form, store a password hash and return a token so React can sign in immediately.
const register = async (req, res) => {
  try {
    const { name, email, password } = req.body || {};

    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email and password are required' });
    }

    // All three must be text: not a number, a list or an object
    if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ message: 'Name, email and password must be text' });
    }

    // Remove extra spaces and make the email lowercase
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName === '') {
      return res.status(400).json({ message: 'Name cannot be empty' });
    }

    // Simple email check: something@something.something
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(cleanEmail)) {
      return res.status(400).json({ message: 'Please enter a valid email' });
    }

    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }

    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser) {
      // 409 Conflict: the email is already taken (as in Lab 9)
      return res.status(409).json({ message: 'This email is already registered' });
    }

    // Hash the password before inserting the account. The original text never goes into the user document.
    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await User.create({ name: cleanName, email: cleanEmail, password: hashedPassword });

    const token = createToken(user._id);

    // HTTP 201 tells React a new account exists. Return only the fields needed for login.
    res.status(201).json({
      token,
      user: { id: user._id, name: user.name, email: user.email }
    });
  } catch (error) {
    // 11000 means MongoDB found the same email twice (unique field)
    if (error.code === 11000) {
      return res.status(409).json({ message: 'This email is already registered' });
    }
    // The real error is printed in the backend terminal, never sent to the user
    console.error('Register error:', error);
    res.status(500).json({ message: 'Something went wrong, please try again' });
  }
};

// POST /api/auth/login
// Look up the normalized email and compare the submitted password with the stored hash.
const login = async (req, res) => {
  try {
    const { email, password } = req.body || {};

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ message: 'Email and password must be text' });
    }

    const cleanEmail = email.trim().toLowerCase();

    // The schema hides passwords by default, so login explicitly requests the hash for comparison.
    const user = await User.findOne({ email: cleanEmail }).select('+password');
    if (!user) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    // Only a successful comparison earns a new token.
    const token = createToken(user._id);

    res.status(200).json({
      token,
      user: { id: user._id, name: user.name, email: user.email }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Something went wrong, please try again' });
  }
};

// GET /api/auth/me  (needs a token)
// Fetch the account named by the verified token so React can restore the current user.
const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      // The token is fine but the account no longer exists: log in again
      return res.status(401).json({ message: 'Please log in again' });
    }
    res.status(200).json({ user: { id: user._id, name: user.name, email: user.email } });
  } catch (error) {
    console.error('Get me error:', error);
    res.status(500).json({ message: 'Something went wrong, please try again' });
  }
};

module.exports = { register, login, getMe };
