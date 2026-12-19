// Use a local payment store and a simulated Stripe client to exercise checkout and refunds.
// Mira: online payments for paid tutoring sessions (Stripe test mode).
// Run with: node --test tests/payments.test.js
const assert = require('node:assert/strict');
const { test, beforeEach } = require('node:test');
const mongoose = require('mongoose');
const Payment = require('../models/Payment');
const SessionRequest = require('../models/SessionRequest');
const paymentService = require('../services/paymentService');

process.env.STRIPE_SECRET_KEY = 'sk_test_fake';
process.env.STRIPE_CURRENCY = 'egp';

// Create a sample MongoDB ID without inserting any data.
const oid = () => new mongoose.Types.ObjectId();
const studentId = oid();
const tutorId = oid();
const bookingId = oid();
const paymentId = oid();
const HOUR = 3_600_000;

// Let the controller chain queries against test data without connecting to MongoDB.
function chain(result) {
    return {
        select() { return this; },
        populate() { return this; },
        session() { return this; },
        then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); }
    };
}

// A tiny in-memory Payment collection that understands the filters the service uses
let payments;
// Check the simulated record against the conditions used by the real update.
const matches = (doc, filter) => Object.entries(filter).every(([key, value]) => {
    if (key === '_id' || key === 'sessionRequest') return String(doc[key]) === String(value);
    return doc[key] === value;
});
// Model payment persistence in memory so the test can inspect the final state.
function installPaymentStore() {
    payments = [];
    // Simulate insert-if-missing and conditional updates, including the checkout attempt counter.
    Payment.findOneAndUpdate = async (filter, update) => {
        let doc = payments.find(item => matches(item, filter));
        if (!doc && update.$setOnInsert) {
            doc = { _id: paymentId, checkoutSessionId: null, paymentIntentId: null, ...update.$setOnInsert };
            payments.push(doc);
            return { ...doc };
        }
        if (!doc) return null;
        Object.assign(doc, update.$set || {});
        for (const [key, value] of Object.entries(update.$inc || {})) doc[key] += value;
        return { ...doc };
    };
    // Change the matching in-memory record without returning a new payment.
    Payment.updateOne = async (filter, update) => {
        const doc = payments.find(item => matches(item, filter));
        if (doc) Object.assign(doc, update.$set || {});
    };
    // Return a copy to avoid changing stored data just by editing a query result.
    Payment.findById = async id => {
        const doc = payments.find(item => String(item._id) === String(id));
        return doc ? { ...doc } : null;
    };
    // Match a payment by the supplied booking and status conditions.
    Payment.findOne = async filter => {
        const doc = payments.find(item => matches(item, filter));
        return doc ? { ...doc } : null;
    };
    Payment.exists = filter => chain(payments.some(item => matches(item, filter)) ? { _id: paymentId } : null);
}

let booking;
let stripe;
let checkouts;

// Simulate the checkout and refund APIs so no money moves during tests.
function fakeStripe() {
    checkouts = {};
    const calls = { create: [], refunds: [], expired: [] };
    stripe = {
        calls,
        checkout: {
            sessions: {
                // Record the checkout parameters so the test can inspect the amount and provider references.
                create: async (params, options) => {
                    calls.create.push({ params, options });
                    const id = `cs_test_${calls.create.length}`;
                    checkouts[id] = {
                        id, url: `https://checkout.stripe.com/${id}`, status: 'open', payment_status: 'unpaid',
                        expires_at: params.expires_at, amount_total: params.line_items[0].price_data.unit_amount,
                        currency: params.line_items[0].price_data.currency, metadata: params.metadata,
                        payment_intent: null
                    };
                    return checkouts[id];
                },
                // Return the simulated provider's latest view of this checkout.
                retrieve: async id => checkouts[id],
                // Track when the service retires an old checkout link.
                expire: async id => { calls.expired.push(id); checkouts[id].status = 'expired'; }
            }
        },
        refunds: {
            // Record refund requests and issue an artificial reference without contacting Stripe.
            create: async (params, options) => {
                calls.refunds.push({ params, options });
                return { id: `re_${calls.refunds.length}` };
            }
        }
    };
    paymentService.setStripeClientForTests(stripe);
}

// Mark the sample checkout as paid so confirmation can read the provider's result.
function pay(id, overrides = {}) {
    Object.assign(checkouts[id], { status: 'complete', payment_status: 'paid', payment_intent: `pi_${id}` }, overrides);
}

// Reset the simulated provider and start each scenario with an accepted future lesson.
beforeEach(() => {
    installPaymentStore();
    fakeStripe();
    booking = {
        _id: bookingId, student: studentId, status: 'Accepted', price: 150,
        scheduledAt: new Date(Date.now() + 72 * HOUR), listing: { title: 'Python basics', tutor: tutorId }
    };
    SessionRequest.findById = () => chain(booking);
});

// Start checkout as the selected student using the simulated payment service dependencies.
const checkout = (student = studentId) =>
    paymentService.startCheckout({ sessionRequestId: String(bookingId), studentId: String(student) });

// Check the free default, valid decimals and inputs that fall outside the pricing rules.
test('price parsing: free, valid and invalid prices', () => {
    assert.deepEqual(paymentService.parsePrice(undefined), { price: 0 });
    assert.deepEqual(paymentService.parsePrice(''), { price: 0 });
    assert.deepEqual(paymentService.parsePrice('150.50'), { price: 150.5 });
    assert.deepEqual(paymentService.parsePrice(200), { price: 200 });
    for (const bad of ['-5', 'abc', '10', '1.999', '20000', {}, true]) {
        assert.ok(paymentService.parsePrice(bad).error, `expected ${bad} to fail`);
    }
});

// Inspect the Stripe request to verify the amount comes from the booking in the correct unit.
test('checkout uses the price saved on the booking, in piastres', async () => {
    const result = await checkout();
    assert.equal(result.url, 'https://checkout.stripe.com/cs_test_1');
    const { params, options } = stripe.calls.create[0];
    assert.equal(params.line_items[0].price_data.unit_amount, 15000);
    assert.equal(params.line_items[0].price_data.currency, 'egp');
    assert.equal(params.metadata.paymentId, String(paymentId));
    assert.match(options.idempotencyKey, /^checkout:/);
    assert.equal(payments[0].checkoutSessionId, 'cs_test_1');
});

// Try ineligible bookings and identities before allowing the service to create a checkout.
test('checkout refuses another student, free, unaccepted and past sessions', async () => {
    await assert.rejects(checkout(oid()), { status: 403 });
    booking.price = 0;
    await assert.rejects(checkout(), { status: 400 });
    booking.price = 150;
    booking.status = 'Pending';
    await assert.rejects(checkout(), { status: 400 });
    booking.status = 'Accepted';
    booking.scheduledAt = new Date(Date.now() - HOUR);
    await assert.rejects(checkout(), { status: 400 });
    assert.equal(stripe.calls.create.length, 0);
});

// Compare checkout references after two clicks to detect accidental duplicate payment pages.
test('clicking Pay twice reuses the same open checkout page', async () => {
    const first = await checkout();
    const second = await checkout();
    assert.equal(first.url, second.url);
    assert.equal(stripe.calls.create.length, 1);
});

// Simulate successful checkout and verify that another confirmation preserves the saved result.
test('confirming checks Stripe, then marks the payment Paid once', async () => {
    await checkout();
    pay('cs_test_1');
    const result = await paymentService.confirmCheckout({ checkoutSessionId: 'cs_test_1', studentId: String(studentId) });
    assert.equal(result.paid, true);
    assert.equal(payments[0].status, 'Paid');
    assert.equal(payments[0].paymentIntentId, 'pi_cs_test_1');

    // Webhook arriving afterwards changes nothing
    const again = await paymentService.confirmCheckout({ checkoutSessionId: 'cs_test_1' });
    assert.equal(again.paid, true);
    assert.equal(stripe.calls.refunds.length, 0);

    await assert.rejects(checkout(), { status: 409 });
});

// A checkout page can exist before any money has been collected.
test('an unpaid checkout is not marked as paid', async () => {
    await checkout();
    const result = await paymentService.confirmCheckout({ checkoutSessionId: 'cs_test_1', studentId: String(studentId) });
    assert.equal(result.paid, false);
    assert.equal(payments[0].status, 'Pending');
});

// Change the provider amount to check that a mismatched payment receives no credit.
test('a wrong amount from the provider is rejected', async () => {
    await checkout();
    pay('cs_test_1', { amount_total: 100 });
    await assert.rejects(
        paymentService.confirmCheckout({ checkoutSessionId: 'cs_test_1', studentId: String(studentId) }),
        { status: 409 }
    );
    assert.equal(payments[0].status, 'Pending');
});

// Attempt confirmation with a different account to test payment ownership.
test('another student cannot confirm someone else\'s payment', async () => {
    await checkout();
    pay('cs_test_1');
    await assert.rejects(
        paymentService.confirmCheckout({ checkoutSessionId: 'cs_test_1', studentId: String(oid()) }),
        { status: 403 }
    );
});

// Simulate two actual charges and inspect the refund for the extra payment.
test('a second payment for an already paid session is refunded automatically', async () => {
    await checkout();
    // First checkout expires, a second one is opened, and somehow both get paid
    checkouts.cs_test_1.expires_at = Math.floor(Date.now() / 1000);
    await checkout();
    pay('cs_test_2');
    await paymentService.confirmCheckout({ checkoutSessionId: 'cs_test_2' });
    pay('cs_test_1');
    await paymentService.confirmCheckout({ checkoutSessionId: 'cs_test_1' });
    assert.equal(stripe.calls.refunds.length, 1);
    assert.equal(stripe.calls.refunds[0].params.payment_intent, 'pi_cs_test_1');
    assert.equal(payments[0].paymentIntentId, 'pi_cs_test_2');
});

// Change the booking while checkout is open to exercise the late payment refund path.
test('payment that arrives after the booking was cancelled is refunded', async () => {
    await checkout();
    booking.status = 'Cancelled';
    pay('cs_test_1');
    const result = await paymentService.confirmCheckout({ checkoutSessionId: 'cs_test_1' });
    assert.equal(result.paid, false);
    assert.equal(payments[0].status, 'Refunded');
});

// Build a payment scenario in which money has already been collected.
async function paidBooking() {
    await checkout();
    pay('cs_test_1');
    await paymentService.confirmCheckout({ checkoutSessionId: 'cs_test_1' });
}

// Place the booking outside the cancellation cutoff and check the resulting refund.
test('student cancels 24h+ before: full refund, only once', async () => {
    await paidBooking();
    const result = await paymentService.handleBookingClosed({
        sessionRequestId: bookingId, reason: 'student_cancelled', scheduledAt: new Date(Date.now() + 25 * HOUR)
    });
    assert.deepEqual(result, { refunded: true, policy: 'full_refund' });
    assert.equal(payments[0].status, 'Refunded');
    assert.match(stripe.calls.refunds[0].options.idempotencyKey, /^refund:/);

    const again = await paymentService.handleBookingClosed({
        sessionRequestId: bookingId, reason: 'student_cancelled', scheduledAt: new Date(Date.now() + 25 * HOUR)
    });
    assert.equal(again.refunded, false);
    assert.equal(stripe.calls.refunds.length, 1);
});

// Move the start inside the cutoff and verify the student's cancellation policy.
test('student cancels less than 24h before: no refund', async () => {
    await paidBooking();
    const result = await paymentService.handleBookingClosed({
        sessionRequestId: bookingId, reason: 'student_cancelled', scheduledAt: new Date(Date.now() + 5 * HOUR)
    });
    assert.deepEqual(result, { refunded: false, policy: 'late_cancellation' });
    assert.equal(payments[0].status, 'Paid');
});

// Check the separate tutor decision rule for returning money after rejection.
test('tutor rejects a paid session: full refund even close to the start', async () => {
    await paidBooking();
    const result = await paymentService.handleBookingClosed({ sessionRequestId: bookingId, reason: 'tutor_rejected' });
    assert.equal(result.refunded, true);
});

// Fail the provider request and inspect the saved refund state for follow-up.
test('a failed refund is recorded, not lost', async () => {
    await paidBooking();
    stripe.refunds.create = async () => { throw new Error('card network down'); };
    const result = await paymentService.handleBookingClosed({ sessionRequestId: bookingId, reason: 'tutor_rejected' });
    assert.deepEqual(result, { refunded: false, policy: 'refund_failed' });
    assert.equal(payments[0].status, 'RefundFailed');
});

// Compare free and paid bookings against the completion rule used by the tutor controller.
test('a paid session cannot be completed until it is paid; free sessions always can', async () => {
    assert.equal(await paymentService.isPaidOrFree({ _id: bookingId, price: 0 }), true);
    assert.equal(await paymentService.isPaidOrFree({ _id: bookingId, price: 150 }), false);
    await paidBooking();
    assert.equal(await paymentService.isPaidOrFree({ _id: bookingId, price: 150 }), true);
});

// Vary configuration to check that checkout stays disabled when a key cannot be used.
test('live Stripe keys and missing keys are refused', async () => {
    paymentService.setStripeClientForTests(null);
    process.env.STRIPE_SECRET_KEY = 'sk_live_real';
    await assert.rejects(checkout(), { status: 503 });
    delete process.env.STRIPE_SECRET_KEY;
    await assert.rejects(checkout(), { status: 503 });
    process.env.STRIPE_SECRET_KEY = 'sk_test_fake';
});

// Inspect the schema to ensure it stores provider references without collecting card details.
test('the Payment model has no card fields and one record per session', () => {
    const fields = Object.keys(Payment.schema.paths).join(' ').toLowerCase();
    assert.doesNotMatch(fields, /card|cvc|cvv|pan|expiry/);
    assert.equal(Payment.schema.path('sessionRequest').options.unique, true);
});
