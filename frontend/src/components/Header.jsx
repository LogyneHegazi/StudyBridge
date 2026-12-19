import { NavLink, Link } from 'react-router-dom';
import Icon from './ui/Icon';

// Give visitors public navigation links before they have a signed-in sidebar.
export default function Header() {
    return (
        <header className="public-header">
            <div className="public-header-inner">
                <Link to="/" className="shell-brand">
                    <span className="shell-brand-mark"><Icon name="brand" /></span>
                    Study Bridge
                </Link>
                <nav aria-label="Public navigation" className="public-nav">
                    <NavLink to="/" end className="public-nav-link">Home</NavLink>
                    <NavLink to="/login" className="public-nav-link">Log in</NavLink>
                    <NavLink to="/register" className="ui-button">Register</NavLink>
                </nav>
            </div>
        </header>
    );
}
