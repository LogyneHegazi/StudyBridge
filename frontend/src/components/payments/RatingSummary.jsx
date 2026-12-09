import './payments.css';

// "★ 4.5 (2 reviews)" or "No reviews yet", shown on listing cards
export default function RatingSummary({ summary }) {
    if (!summary) return null;
    if (!summary.count) return <span className="rating-summary rating-summary--empty">No reviews yet</span>;
    return (
        <span className="rating-summary" aria-label={`Rated ${summary.average} out of 5 from ${summary.count} reviews`}>
            <span className="rating-summary-star" aria-hidden="true">★</span>
            <strong>{summary.average.toFixed(1)}</strong>
            <span>({summary.count} {summary.count === 1 ? 'review' : 'reviews'})</span>
        </span>
    );
}
