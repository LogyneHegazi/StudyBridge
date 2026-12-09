import StatusBadge from '../ui/StatusBadge';

export default function BookingSummary({ counts, label }) {
    return (
        <dl className="booking-summary" aria-label={label}>
            {counts.map(({ label, count, status }) => (
                <div key={label} className="ui-panel booking-summary-item">
                    <dt>{status ? <StatusBadge status={status} /> : label}</dt>
                    <dd>{count}</dd>
                </div>
            ))}
        </dl>
    );
}
