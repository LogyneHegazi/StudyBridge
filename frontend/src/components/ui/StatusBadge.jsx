// Display a booking status with a matching visual style so cards use consistent labels.
export default function StatusBadge({ status }) {
    const label = status || 'Unknown';
    return <span className={`ui-badge ui-badge--${label.toLowerCase()}`}>{label}</span>;
}
