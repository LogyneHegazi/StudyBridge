import { Link, NavLink } from 'react-router-dom';
import Icon from '../ui/Icon';
import { navigationGroups } from './navigation';

export default function AppSidebar({ open, onNavigate, onLogout }) {
    return (
        <aside className="app-sidebar" id="app-navigation" data-open={open}>
            <Link to="/" className="shell-brand shell-brand--sidebar" onClick={onNavigate}>
                <span className="shell-brand-mark"><Icon name="brand" /></span>
                Study Bridge
            </Link>

            <nav aria-label="Application" className="sidebar-nav">
                {navigationGroups.map(({ label, links }) => (
                    <div key={label} className="sidebar-group">
                        <p className="sidebar-group-label">{label}</p>
                        <ul aria-label={label}>
                            {links.map(({ to, label, icon }) => (
                                <li key={to}>
                                    <NavLink to={to} end className="sidebar-link" onClick={onNavigate}>
                                        <Icon name={icon} />
                                        {label}
                                    </NavLink>
                                </li>
                            ))}
                            {label === 'Account' && (
                                <li>
                                    <button type="button" className="sidebar-link" onClick={onLogout}>
                                        <Icon name="logout" />
                                        Logout
                                    </button>
                                </li>
                            )}
                        </ul>
                    </div>
                ))}
            </nav>
        </aside>
    );
}
