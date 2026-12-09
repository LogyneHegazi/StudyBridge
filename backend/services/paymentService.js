const mongoose = require('mongoose');
const Stripe = require('stripe');
const Payment = require('../models/Payment');
const SessionRequest = require('../models/SessionRequest');

// ---------------------------------------------------------------------------
// Payment rules (agreed with the team, see README "Payments")
//  - Free listings (price 0) never need a payment.
//  - Paid sessions are paid AFTER the tutor accepts, and before the session starts.
//  - A tutor can only mark a paid session as Completed once it is paid.
//  - Student cancels 24 hours or more before the start: full refund.
//  - Student cancels less than 24 hours before the start: no refund.
//  - Tutor rejects a paid session (e.g. after a reschedule): full refund.
//  - A payment that arrives for a session that was already cancelled or
//    rejected, or a second payment for the same session, is refunded in full.
// ---------------------------------------------------------------------------
const REFUND_WINDOW_HOURS = 24;
const MIN_PAID_PRICE = 30;
const MAX_PRICE = 10000;
const CHECKOUT_MINUTES = 30;

class PaymentError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

const currency = () => (process.env.STRIPE_CURRENCY || 'egp').toLowerCase();
const frontendUrl = () => (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');

let stripeClient = null;
let stripeKey = null;

// The secret key only ever lives in backend/.env (which git ignores).
// Only Stripe test-mode (sandbox) keys are accepted unless live mode is
// switched on deliberately.
function getStripe() {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) {
        throw new PaymentError(503, 'Online payments are not set up yet.');
    }
    if (!key.startsWith('sk_test_') && process.env.PAYMENTS_ALLOW_LIVE !== 'true') {
        throw new PaymentError(503, 'Only Stripe test keys are allowed in this project.');
    }
    if (!stripeClient || stripeKey !== key) {
        stripeClient = new Stripe(key);
        stripeKey = key;
    }
    return stripeClient;
}

// Lets the tests swap in a fake Stripe client
function setStripeClientForTests(client) {
    stripeClient = client;
    stripeKey = client ? process.env.STRIPE_SECRET_KEY : null;
}

function isConfigured() {
    try {
        getStripe();
        return true;
    } catch {
        return false;
    }
}

// 150 EGP -> 15000 piastres
function toMinorUnits(price) {
    return Math.round(Number(price) * 100);
}

// Checks a listing price typed by a tutor. Returns { price } or { error }.
// Accepts 150, "150" or "150.50". 0 means the listing is free.
function parsePrice(value) {
    if (value === undefined || value === null || value === '') {
        return { price: 0 };
    }
    const text = typeof value === 'number' ? String(value) : value;
    if (typeof text !== 'string' || !/^\d+(\.\d{1,2})?$/.test(text.trim())) {
        return { error: 'Price must be a number with at most 2 decimal places.' };
    }
    const price = Number(text.trim());
    if (price !== 0 && (price < MIN_PAID_PRICE || price > MAX_PRICE)) {
        return { error: `Price must be 0 (free) or between ${MIN_PAID_PRICE} and ${MAX_PRICE}.` };
    }
    return { price };
}

function publicPayment(payment) {
    if (!payment) return null;
    return {
        id: payment._id,
        sessionRequest: payment.sessionRequest,
        amount: payment.amount,
        currency: payment.currency,
        status: payment.status,
        paidAt: payment.paidAt,
        refundedAt: payment.refundedAt,
        refundReason: payment.refundReason
    };
}

// Finds the payment record of a booking, creating it the first time.
// The unique index on sessionRequest means two clicks at once still share one record.
async function findOrCreatePayment(booking, tutorId, amount) {
    try {
        return await Payment.findOneAndUpdate(
            { sessionRequest: booking._id },
            {
                $setOnInsert: {
                    sessionRequest: booking._id,
                    student: booking.student,
                    tutor: tutorId,
                    amount,
                    currency: currency(),
                    status: 'Pending',
                    attempt: 0
                }
            },
            { upsert: true, returnDocument: 'after', runValidators: true }
        );
    } catch (error) {
        if (error.code === 11000) {
            return Payment.findOne({ sessionRequest: booking._id });
        }
        throw error;
    }
}

// POST /api/payments/checkout
// Starts (or reopens) a Stripe Checkout page for one accepted, paid session.
async function startCheckout({ sessionRequestId, studentId }) {
    if (typeof sessionRequestId !== 'string' || !mongoose.isObjectIdOrHexString(sessionRequestId)) {
        throw new PaymentError(400, 'A valid session is required.');
    }

    const booking = await SessionRequest.findById(sessionRequestId)
        .populate({ path: 'listing', select: 'title tutor' });

    if (!booking) throw new PaymentError(404, 'Session not found.');
    if (String(booking.student) !== studentId) {
        throw new PaymentError(403, 'You can only pay for your own sessions.');
    }
    if (!(booking.price > 0)) {
        throw new PaymentError(400, 'This session is free. No payment is needed.');
    }
    if (booking.status !== 'Accepted') {
        throw new PaymentError(400, 'You can pay once the tutor has accepted your request.');
    }
    if (!(booking.scheduledAt > new Date())) {
        throw new PaymentError(400, 'This session has already started, so it can no longer be paid online.');
    }
    if (!booking.listing?.tutor) {
        throw new PaymentError(409, 'The tutor for this session could not be found.');
    }

    const stripe = getStripe();
    // The amount always comes from the price saved on the booking, never from the browser.
    const amount = toMinorUnits(booking.price);
    let payment = await findOrCreatePayment(booking, booking.listing.tutor, amount);

    if (payment.status === 'Paid') throw new PaymentError(409, 'This session is already paid.');
    if (payment.status !== 'Pending') throw new PaymentError(409, 'This session\'s payment was refunded.');

    // Reuse a checkout page that is still open
    if (payment.checkoutSessionId) {
        const existing = await stripe.checkout.sessions.retrieve(payment.checkoutSessionId);
        if (existing.status === 'complete') {
            const result = await confirmCheckout({ checkoutSessionId: existing.id, studentId });
            if (result.paid) throw new PaymentError(409, 'This session is already paid.');
        }
        if (existing.status === 'open' && existing.expires_at * 1000 > Date.now() + 60_000) {
            return { url: existing.url, payment: publicPayment(payment) };
        }
        if (existing.status === 'open') {
            // Nearly expired: close it so it can never be paid alongside the new one
            await stripe.checkout.sessions.expire(existing.id).catch(() => {});
        }
    }

    // Claim the next attempt number. If two requests race, only one wins.
    const claimed = await Payment.findOneAndUpdate(
        { _id: payment._id, status: 'Pending', attempt: payment.attempt },
        { $inc: { attempt: 1 }, $set: { amount, currency: currency() } },
        { returnDocument: 'after' }
    );
    if (!claimed) {
        throw new PaymentError(409, 'A payment page is already being prepared. Please try again in a moment.');
    }
    payment = claimed;

    const checkout = await stripe.checkout.sessions.create({
        mode: 'payment',
        client_reference_id: String(booking._id),
        line_items: [{
            quantity: 1,
            price_data: {
                currency: payment.currency,
                unit_amount: payment.amount,
                product_data: { name: `Tutoring session: ${booking.listing.title || 'Study Bridge'}`.slice(0, 250) }
            }
        }],
        metadata: { paymentId: String(payment._id), sessionRequestId: String(booking._id) },
        payment_intent_data: {
            metadata: { paymentId: String(payment._id), sessionRequestId: String(booking._id) }
        },
        expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_MINUTES * 60,
        success_url: `${frontendUrl()}/my-sessions?payment=success&checkout_session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${frontendUrl()}/my-sessions?payment=cancelled`
    }, { idempotencyKey: `checkout:${payment._id}:${payment.attempt}` });

    await Payment.updateOne(
        { _id: payment._id, status: 'Pending' },
        {
            $set: {
                checkoutSessionId: checkout.id,
                checkoutUrl: checkout.url,
                checkoutExpiresAt: new Date(checkout.expires_at * 1000),
                lastError: ''
            }
        }
    );

    return { url: checkout.url, payment: publicPayment(payment) };
}

// Asks Stripe whether a checkout was really paid, and records it.
// Used by the success page (POST /api/payments/confirm) and by the Stripe webhook.
// Safe to call many times for the same checkout.
async function confirmCheckout({ checkoutSessionId, studentId = null }) {
    if (typeof checkoutSessionId !== 'string' || !/^cs_[A-Za-z0-9_]+$/.test(checkoutSessionId)) {
        throw new PaymentError(400, 'Invalid checkout reference.');
    }

    const stripe = getStripe();
    // Never trust what the browser says: read the result straight from Stripe
    const checkout = await stripe.checkout.sessions.retrieve(checkoutSessionId);
    const paymentId = checkout.metadata?.paymentId;

    if (!paymentId || !mongoose.isObjectIdOrHexString(paymentId)) {
        throw new PaymentError(404, 'Payment not found.');
    }
    let payment = await Payment.findById(paymentId);
    if (!payment) throw new PaymentError(404, 'Payment not found.');
    if (studentId && String(payment.student) !== studentId) {
        throw new PaymentError(403, 'This payment belongs to another student.');
    }

    if (checkout.status !== 'complete' || checkout.payment_status !== 'paid') {
        return { paid: false, payment: publicPayment(payment) };
    }

    // The amount and currency Stripe charged must match what we asked for
    if (checkout.amount_total !== payment.amount || checkout.currency !== payment.currency) {
        await Payment.updateOne({ _id: payment._id }, {
            $set: { lastError: `Amount mismatch on ${checkout.id}: ${checkout.amount_total} ${checkout.currency}` }
        });
        throw new PaymentError(409, 'The paid amount does not match the session price. Please contact support.');
    }

    const intentId = typeof checkout.payment_intent === 'string'
        ? checkout.payment_intent
        : checkout.payment_intent?.id ?? null;

    // Only one checkout can turn a payment from Pending into Paid
    const marked = await Payment.findOneAndUpdate(
        { _id: payment._id, status: 'Pending' },
        {
            $set: {
                status: 'Paid',
                paidAt: new Date(),
                paymentIntentId: intentId,
                checkoutSessionId: checkout.id,
                lastError: ''
            }
        },
        { returnDocument: 'after' }
    );

    if (!marked) {
        payment = await Payment.findById(payment._id);
        // A second, different payment for a session that is already paid: give it back
        if (intentId && payment.paymentIntentId && payment.paymentIntentId !== intentId) {
            await stripe.refunds.create(
                { payment_intent: intentId, metadata: { paymentId: String(payment._id), reason: 'duplicate_payment' } },
                { idempotencyKey: `duplicate-refund:${intentId}` }
            ).catch(error => console.error('Duplicate payment refund failed:', error.message));
        }
        return { paid: payment.status === 'Paid', payment: publicPayment(payment) };
    }

    // Close any other open checkout page for this payment
    if (payment.checkoutSessionId && payment.checkoutSessionId !== checkout.id) {
        await stripe.checkout.sessions.expire(payment.checkoutSessionId).catch(() => {});
    }

    // Paid after the booking was cancelled or rejected: refund straight away
    const booking = await SessionRequest.findById(marked.sessionRequest).select('status');
    if (!booking || ['Cancelled', 'Rejected'].includes(booking.status)) {
        const refund = await refundPayment(marked, 'booking_closed_before_payment');
        return { paid: false, refunded: refund.refunded, payment: publicPayment(refund.payment ?? marked) };
    }

    return { paid: true, payment: publicPayment(marked) };
}

// Sends the money back for one Paid payment. Returns { refunded, payment }.
async function refundPayment(payment, reason) {
    const stripe = getStripe();

    // Claim the refund first so it can only ever happen once
    const claimed = await Payment.findOneAndUpdate(
        { _id: payment._id, status: 'Paid' },
        { $set: { status: 'RefundPending', refundReason: reason } },
        { returnDocument: 'after' }
    );
    if (!claimed) return { refunded: false, payment };

    try {
        const refund = await stripe.refunds.create(
            { payment_intent: claimed.paymentIntentId, metadata: { paymentId: String(claimed._id), reason } },
            { idempotencyKey: `refund:${claimed._id}` }
        );
        const updated = await Payment.findOneAndUpdate(
            { _id: claimed._id },
            { $set: { status: 'Refunded', refundId: refund.id, refundedAt: new Date(), lastError: '' } },
            { returnDocument: 'after' }
        );
        return { refunded: true, payment: updated };
    } catch (error) {
        console.error('Refund failed:', error.message);
        const updated = await Payment.findOneAndUpdate(
            { _id: claimed._id },
            { $set: { status: 'RefundFailed', lastError: error.message } },
            { returnDocument: 'after' }
        );
        return { refunded: false, failed: true, payment: updated };
    }
}

// Called after a booking is cancelled by the student or rejected by the tutor.
// Applies the refund rules above. Never throws, so the booking change itself
// is never undone by a payment problem.
async function handleBookingClosed({ sessionRequestId, reason, scheduledAt }) {
    try {
        const payment = await Payment.findOne({ sessionRequest: sessionRequestId, status: 'Paid' });
        if (!payment) return { refunded: false, policy: 'no_payment' };

        if (reason === 'student_cancelled') {
            const start = new Date(scheduledAt).getTime();
            const hoursLeft = (start - Date.now()) / 3_600_000;
            if (!Number.isFinite(hoursLeft) || hoursLeft < REFUND_WINDOW_HOURS) {
                return { refunded: false, policy: 'late_cancellation' };
            }
        }

        const result = await refundPayment(payment, reason);
        return {
            refunded: result.refunded,
            policy: result.failed ? 'refund_failed' : 'full_refund'
        };
    } catch (error) {
        console.error('Refund check after booking change failed:', error.message);
        return { refunded: false, policy: 'refund_failed' };
    }
}

// Booking rule for Ziad's status change: a paid session must be paid before
// the tutor can mark it Completed. Runs inside the booking transaction.
async function isPaidOrFree(request, session) {
    if (!(request.price > 0)) return true;
    const query = Payment.exists({ sessionRequest: request._id, status: 'Paid' });
    return Boolean(session ? await query.session(session) : await query);
}

// Stripe webhook: Stripe tells the server directly that a checkout was paid,
// even if the student closed the tab before coming back to the site.
function readWebhookEvent(rawBody, signature) {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) throw new PaymentError(503, 'Stripe webhook is not set up.');
    try {
        return getStripe().webhooks.constructEvent(rawBody, signature, secret);
    } catch (error) {
        if (error instanceof PaymentError) throw error;
        throw new PaymentError(400, 'Invalid Stripe signature.');
    }
}

module.exports = {
    PaymentError,
    REFUND_WINDOW_HOURS,
    MIN_PAID_PRICE,
    MAX_PRICE,
    currency,
    isConfigured,
    toMinorUnits,
    parsePrice,
    publicPayment,
    startCheckout,
    confirmCheckout,
    refundPayment,
    handleBookingClosed,
    isPaidOrFree,
    readWebhookEvent,
    setStripeClientForTests
};
