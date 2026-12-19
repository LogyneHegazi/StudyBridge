import StatusBadge from '../ui/StatusBadge';
import PriceTag from './PriceTag';
import { formatMinorUnits, REFUND_WINDOW_HOURS } from '../../services/paymentService';
import './payments.css';

const paymentLabels = {
    Paid: 'Paid',
    RefundPending: 'Refund in progress',
    Refunded: 'Refunded',
    RefundFailed: 'Refund failed',
};

// Price and payment state of one booking on My Sessions
// Combine the booking and payment states to decide what to display and when to offer the onPay action.
export default function PaymentBox({ session, payment, paymentsEnabled, isUpcoming, busy, onPay }) {
    if (!(session.price > 0)) {
        return (
            <div className="payment-box">
                <div className="payment-box-row"><span>Price</span><PriceTag price={0} /></div>
            </div>
        );
    }

    // Combine payment and booking status because an accepted session can still be unpaid.
    const status = payment?.status;
    const settled = status && status !== 'Pending';
    const canPay = !settled && session.status === 'Accepted' && isUpcoming;

    return (
        <div className="payment-box">
            <div className="payment-box-row">
                <span>Price</span>
                <PriceTag price={session.price} />
            </div>

            {/* A settled payment has a recorded outcome, so show its details instead of offering another checkout. */}
            {settled && (
                <div className="payment-box-row">
                    <span>Payment</span>
                    <StatusBadge status={paymentLabels[status]} />
                </div>
            )}
            {status === 'Paid' && (
                <p className="payment-note">
                    {formatMinorUnits(payment.amount, payment.currency)} paid. Cancel at least {REFUND_WINDOW_HOURS} hours
                    before the start for a full refund.
                </p>
            )}
            {status === 'Refunded' && <p className="payment-note">Your payment was refunded in full.</p>}
            {status === 'RefundFailed' && (
                <p className="payment-note">The refund could not be completed automatically. Please contact your tutor or the team.</p>
            )}

            {!settled && session.status === 'Pending' && (
                <p className="payment-note">You will pay after the tutor accepts your request. Nothing is charged now.</p>
            )}
            {!settled && session.status === 'Accepted' && !isUpcoming && (
                <p className="payment-note">This session was not paid before it started.</p>
            )}
            {/* Only eligible sessions reach this button. The parent performs checkout and supplies the busy flag. */}
            {canPay && (
                paymentsEnabled ? (
                    <button type="button" className="ui-button" disabled={busy} onClick={onPay}>
                        {busy ? 'Opening payment…' : 'Pay now'}
                    </button>
                ) : <p className="payment-note">Online payment is not available right now.</p>
            )}
        </div>
    );
}
