import { Link, NavLink } from 'react-router-dom';
import Icon from '../ui/Icon';
import { useActivity } from '../activityContext';
import { useNotifications } from '../notificationContext';
import { navigationGroups } from './navigation';

// Build the signed-in links from shared navigation groups. The parent controls visibility and logout.
export default function AppSidebar({ open, onNavigate, onLogout }) {
    const { unreadCount } = useNotifications();
    const { pendingRequests, unreadChats } = useActivity();
    const badges = {
        '/notifications': { count: unreadCount > 0 ? unreadCount : 0, noun: 'unread' },
        '/messages': { count: unreadChats, noun: 'unread' },
        '/incoming-requests': { count: pendingRequests, noun: 'waiting' },
    };

    return (
        <aside className="app-sidebar" id="app-navigation" data-open={open}>
            <Link to="/" className="shell-brand shell-brand--sidebar" onClick={onNavigate}>
                <span className="shell-brand-mark"><Icon name="brand" /></span>
                Study Bridge
            </Link>

            <nav aria-label="Application" className="sidebar-nav">
                {/* Build one section per navigation group so the sidebar and home dashboard use the same destinations. */}
                {navigationGroups.map(({ label, links }) => (
                    <div key={label} className="sidebar-group">
                        <p className="sidebar-group-label">{label}</p>
                        <ul aria-label={label}>
                            {/* Match each destination to its activity count before rendering the link. */}
                            {links.map(({ to, label, icon }) => {
                                const { count = 0, noun = '' } = badges[to] ?? {};
                                return (
                                <li key={to}>
                                    <NavLink to={to} end className="sidebar-link" onClick={onNavigate}
                                        aria-label={count ? `${label}, ${count} ${noun}` : undefined}>
                                        <Icon name={icon} />
                                        {label}
                                        {count > 0 && (
                                            <span className="sidebar-count" aria-hidden="true">{count > 99 ? '99+' : count}</span>
                                        )}
                                    </NavLink>
                                </li>
                                );
                            })}
                            {label === 'Account' && (
                                <li>
                                    <button type="button" className="sidebar-link sidebar-link--logout" onClick={onLogout}>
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
