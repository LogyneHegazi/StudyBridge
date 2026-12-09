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
router.get('/config', protect, getPaymentConfig);
router.get('/mine', protect, getMyPayments);
router.post('/checkout', protect, createCheckout);
router.post('/confirm', protect, confirmPayment);

module.exports = router;
