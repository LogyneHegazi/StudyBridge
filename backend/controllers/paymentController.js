const Payment = require('../models/Payment');
const paymentService = require('../services/paymentService');

const { PaymentError } = paymentService;

function sendError(res, error, fallback) {
    if (error instanceof PaymentError) {
        return res.status(error.status).json({ message: error.message });
    }
    // Errors from Stripe itself (bad key, network...) are logged but not shown in detail
    console.error(fallback, error.message);
    return res.status(502).json({ message: 'The payment provider could not be reached. Please try again.' });
}

// GET /api/payments/config  (needs a token)
// What the frontend needs to show payment information
const getPaymentConfig = (req, res) => {
    res.status(200).json({
        enabled: paymentService.isConfigured(),
        currency: paymentService.currency(),
        refundWindowHours: paymentService.REFUND_WINDOW_HOURS,
        minPaidPrice: paymentService.MIN_PAID_PRICE,
        maxPrice: paymentService.MAX_PRICE
    });
};

// GET /api/payments/mine  (needs a token)
// Payments for sessions where the logged-in user is the student or the tutor
const getMyPayments = async (req, res) => {
    try {
        const payments = await Payment.find({
            $or: [{ student: req.user.id }, { tutor: req.user.id }]
        }).sort({ createdAt: -1 });

        res.status(200).json({ payments: payments.map(paymentService.publicPayment) });
    } catch (error) {
        console.error('Get payments error:', error);
        res.status(500).json({ message: 'Could not load your payments.' });
    }
};

// POST /api/payments/checkout  (needs a token)
// Body: { sessionRequestId }. Returns the Stripe Checkout page to open.
const createCheckout = async (req, res) => {
    try {
        const result = await paymentService.startCheckout({
            sessionRequestId: req.body?.sessionRequestId,
            studentId: req.user.id
        });
        res.status(200).json(result);
    } catch (error) {
        sendError(res, error, 'Create checkout error:');
    }
};

// POST /api/payments/confirm  (needs a token)
// Body: { checkoutSessionId }. Called when Stripe sends the student back.
const confirmPayment = async (req, res) => {
    try {
        const result = await paymentService.confirmCheckout({
            checkoutSessionId: req.body?.checkoutSessionId,
            studentId: req.user.id
        });
        res.status(200).json(result);
    } catch (error) {
        sendError(res, error, 'Confirm payment error:');
    }
};

// POST /api/payments/webhook  (called by Stripe, not by the browser)
// Needs the raw request body, so server.js registers it before express.json()
const stripeWebhook = async (req, res) => {
    let event;
    try {
        event = paymentService.readWebhookEvent(req.body, req.headers['stripe-signature']);
    } catch (error) {
        return sendError(res, error, 'Webhook error:');
    }

    try {
        if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) {
            await paymentService.confirmCheckout({ checkoutSessionId: event.data.object.id });
        }
        res.status(200).json({ received: true });
    } catch (error) {
        // A non-2xx answer makes Stripe retry the event later
        sendError(res, error, 'Webhook processing error:');
    }
};

module.exports = { getPaymentConfig, getMyPayments, createCheckout, confirmPayment, stripeWebhook };
