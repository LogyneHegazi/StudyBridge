import StatusBadge from '../ui/StatusBadge';

// Turn the supplied status counts into a labeled summary above the booking list.
export default function BookingSummary({ counts, label }) {
    return (
        <dl className="booking-summary" aria-label={label}>
            {/* Reuse the status badge for named states and plain text for a total. */}
            {counts.map(({ label, count, status }) => (
                <div key={label} className="ui-panel booking-summary-item">
                    <dt>{status ? <StatusBadge status={status} /> : label}</dt>
                    <dd>{count}</dd>
                </div>
            ))}
        </dl>
    );
}
