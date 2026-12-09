export default function Alert({ tone = 'info', children }) {
    return (
        <div className={`ui-alert ui-alert--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
            {children}
        </div>
    );
}
