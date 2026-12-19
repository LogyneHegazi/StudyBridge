const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

// Verify the Bearer token and put its user ID on req.user. Each controller still checks ownership.
const protect = (req, res, next) => {
  // The header looks like: "Authorization: Bearer eyJhbGci..."
  const authHeader = req.headers.authorization;

  // Without a Bearer header there is no login credential to verify.
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Not logged in' });
  }

  const token = authHeader.split(' ')[1];

  try {
    // Throws an error if the token was changed or has expired
    // A verified signature lets the controller use the token's ID instead of a caller-supplied account ID.
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // The token must hold a real MongoDB id
    if (!mongoose.isValidObjectId(decoded.id)) {
      return res.status(401).json({ message: 'Invalid or expired token' });
    }

    req.user = { id: decoded.id };
    next(); // valid: go on to the controller
  } catch (error) {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
};

module.exports = protect;
