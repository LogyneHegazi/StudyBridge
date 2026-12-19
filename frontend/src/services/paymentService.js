import { authHeader, handleExpiredLogin } from './auth';

const API = 'http://localhost:3000/api/payments';

// Send a payment request with the current token and turn API failures into errors the page can display.
async function send(path, options = {}) {
    const response = await fetch(`${API}${path}`, {
        ...options,
        headers: { ...authHeader(), ...(options.body && { 'Content-Type': 'application/json' }) },
    });
    if (handleExpiredLogin(response)) throw new Error('Your session has expired. Please log in again.');
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Something went wrong with the payment.');
    return data;
}

// GET the public payment settings before enabling checkout controls.
export const getPaymentConfig = () => send('/config');

// GET the signed-in user’s payments for display beside their bookings.
export const getMyPayments = () => send('/mine');

// Returns { url } of the Stripe Checkout page. The amount is decided by the server.
// POST the booking ID and let the backend determine the amount for Stripe.
export const startCheckout = sessionRequestId =>
    send('/checkout', { method: 'POST', body: JSON.stringify({ sessionRequestId }) });

// Asks the server to check with Stripe that the checkout was really paid.
// POST the checkout reference so the server can verify the payment directly with Stripe.
export const confirmPayment = checkoutSessionId =>
    send('/confirm', { method: 'POST', body: JSON.stringify({ checkoutSessionId }) });

// 150 -> "EGP 150", 0 -> "Free"
// Convert the numeric price into a currency label or the free-session label.
export function formatPrice(price, currency = 'egp') {
    const value = Number(price) || 0;
    if (value <= 0) return 'Free';
    const amount = Number.isInteger(value) ? String(value) : value.toFixed(2);
    return `${currency.toUpperCase()} ${amount}`;
}

// Amount in piastres from the server -> "EGP 150"
// Divide Stripe's integer amount by 100 before formatting it as a price.
export const formatMinorUnits = (amount, currency) => formatPrice(amount / 100, currency);

export const REFUND_WINDOW_HOURS = 24;
