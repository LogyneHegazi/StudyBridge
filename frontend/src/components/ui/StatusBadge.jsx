export default function StatusBadge({ status }) {
    const label = status || 'Unknown';
    return <span className={`ui-badge ui-badge--${label.toLowerCase()}`}>{label}</span>;
}
