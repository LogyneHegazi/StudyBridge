const express = require('express');
const {
    getPaymentConfig,
    getMyPayments,
    createCheckout,
    confirmPayment
} = require('../controllers/paymentController');
const protect = require('../middleware/auth');

const router = express.Router();

// The Stripe webhook is registered in server.js because it needs the raw body.
// GET /api/payments/config requires a login. Tell the page which payment options are available without exposing the secret key.
router.get('/config', protect, getPaymentConfig);
// GET /api/payments/mine requires a login. Retrieve payment information for the signed-in account so the page can match it to bookings.
router.get('/mine', protect, getMyPayments);
// POST /api/payments/checkout requires a login. Ask the payment service for a Stripe checkout URL for this student's booking.
router.post('/checkout', protect, createCheckout);
// POST /api/payments/confirm requires a login. Ask Stripe for the payment result instead of trusting the browser's return URL.
router.post('/confirm', protect, confirmPayment);

module.exports = router;
