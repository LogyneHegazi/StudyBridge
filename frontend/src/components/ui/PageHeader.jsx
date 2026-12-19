// Place the page title beside any optional description and actions supplied by the page.
export default function PageHeader({ title, description, actions }) {
    return (
        <header className="ui-page-header">
            <div>
                <h1>{title}</h1>
                {description && <p>{description}</p>}
            </div>
            {actions && <div className="ui-actions">{actions}</div>}
        </header>
    );
}
