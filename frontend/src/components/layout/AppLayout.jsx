import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import Header from '../Header';
import { useNotifications } from '../notificationContext';
import Icon from '../ui/Icon';
import AppSidebar from './AppSidebar';
import { getPageTitle } from './navigation';

export default function AppLayout({ user, onLogout, children }) {
    const location = useLocation();
    const navigate = useNavigate();
    const { unreadCount } = useNotifications();
    const [menuLocation, setMenuLocation] = useState(null);
    const menuOpen = menuLocation === location;
    const menuToggle = useRef(null);
    const [collapsed, setCollapsed] = useState(() => {
        try { return localStorage.getItem('sidebarCollapsed') === 'true'; } catch { return false; }
    });
    const main = useRef(null);

    if (menuLocation && !menuOpen) setMenuLocation(null);

    useEffect(() => {
        if (!menuOpen) return;
        const compact = window.matchMedia('(max-width: 56rem)');

        function closeOnEscape(event) {
            if (event.key === 'Escape' && compact.matches) {
                setMenuLocation(null);
                menuToggle.current?.focus();
            }
        }

        function closeOnResize(event) {
            if (!event.matches) setMenuLocation(null);
        }

        document.addEventListener('keydown', closeOnEscape);
        compact.addEventListener('change', closeOnResize);
        return () => {
            document.removeEventListener('keydown', closeOnEscape);
            compact.removeEventListener('change', closeOnResize);
        };
    }, [menuOpen]);

    function toggleSidebar() {
        setCollapsed(previous => {
            const next = !previous;
            try { localStorage.setItem('sidebarCollapsed', String(next)); } catch { /* storage unavailable */ }
            return next;
        });
    }

    function handleNavigation(event) {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        setMenuLocation(null);
        main.current?.focus({ preventScroll: true });
    }

    function handleLogout() {
        setMenuLocation(null);
        onLogout();
        navigate('/login');
        main.current?.focus({ preventScroll: true });
    }

    const initials = user?.name.trim().split(/\s+/).filter(Boolean).slice(0, 2)
        .map(word => Array.from(word)[0]).join('').toLocaleUpperCase();

    return (
        <div className={user ? 'app-shell' : 'public-shell'} data-sidebar={user && collapsed ? 'collapsed' : 'expanded'}>
            <a href="#main-content" className="skip-link" onClick={() => setMenuLocation(null)}>Skip to content</a>
            {user ? (
                <>
                    <header className="app-topbar">
                        <button ref={menuToggle} type="button" className="shell-icon-button mobile-menu-toggle"
                            aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
                            aria-expanded={menuOpen} aria-controls="app-navigation"
                            onClick={() => setMenuLocation(menuOpen ? null : location)}>
                            <Icon name={menuOpen ? 'close' : 'menu'} />
                        </button>
                        <button type="button" className="shell-icon-button desktop-menu-toggle"
                            aria-label={collapsed ? 'Open sidebar' : 'Close sidebar'}
                            aria-expanded={!collapsed} aria-controls="app-navigation"
                            onClick={toggleSidebar}>
                            <Icon name="menu" />
                        </button>
                        <p className="app-route-title">{getPageTitle(location.pathname)}</p>
                        <div className="topbar-actions">
                            <NavLink to="/notifications" className="shell-icon-button notification-link"
                                aria-label={unreadCount === null ? 'Notifications' : `Notifications, ${unreadCount} unread`}
                                onClick={handleNavigation}>
                                <Icon name="bell" />
                                {unreadCount !== null && (
                                    <span className="shell-notification-count" aria-hidden="true">{unreadCount}</span>
                                )}
                            </NavLink>
                            <span className="visually-hidden" role="status">
                                {unreadCount === null ? '' : `${unreadCount} unread notifications`}
                            </span>
                            <NavLink to="/profile" className="topbar-profile" aria-label={`Profile: ${user.name}`} onClick={handleNavigation}>
                                <span className="shell-avatar" aria-hidden="true">
                                    {initials || <Icon name="user" />}
                                </span>
                                <span className="topbar-name">{user.name}</span>
                            </NavLink>
                        </div>
                    </header>
                    <AppSidebar open={menuOpen} onNavigate={handleNavigation} onLogout={handleLogout} />
                </>
            ) : <Header />}
            <main id="main-content" className="shell-content" ref={main} tabIndex={-1}>
                {children}
            </main>
        </div>
    );
}
