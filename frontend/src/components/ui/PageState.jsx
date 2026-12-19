// Use the kind prop to distinguish loading, error and empty views while allowing a recovery action.
export default function PageState({ kind = 'empty', title, description, action }) {
    const role = kind === 'error' ? 'alert' : kind === 'loading' ? 'status' : undefined;

    return (
        <div className={`ui-panel ui-page-state ui-page-state--${kind}`}>
            <div role={role}>
                <strong>{title}</strong>
                {description && <p>{description}</p>}
            </div>
            {action}
        </div>
    );
}
