import { formatPrice } from '../../services/paymentService';
import './payments.css';

// Shows "Free" or "EGP 150 / session" on listings and bookings
// Format the listing price consistently, including a free session.
export default function PriceTag({ price }) {
    const free = !(Number(price) > 0);
    return (
        <span className={`price-tag${free ? ' price-tag--free' : ''}`}>
            {formatPrice(price)}{!free && <span className="price-tag-unit"> / session</span>}
        </span>
    );
}
