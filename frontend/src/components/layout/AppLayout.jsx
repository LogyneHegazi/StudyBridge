import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import Header from '../Header';
import { useNotifications } from '../notificationContext';
import Icon from '../ui/Icon';
import AppSidebar from './AppSidebar';
import { getPageTitle } from './navigation';

// Wrap the current page in public or signed-in navigation based on the user passed by App.
export default function AppLayout({ user, onLogout, children }) {
    const location = useLocation();
    const navigate = useNavigate();
    const { unreadCount } = useNotifications();
    // Tie the open mobile menu to a location so changing pages closes it.
    const [menuLocation, setMenuLocation] = useState(null);
    const menuOpen = menuLocation === location;
    const menuToggle = useRef(null);
    // Read the desktop preference once when the layout first renders.
    const [collapsed, setCollapsed] = useState(() => {
        try { return localStorage.getItem('sidebarCollapsed') === 'true'; } catch { return false; }
    });
    const main = useRef(null);

    if (menuLocation && !menuOpen) setMenuLocation(null);

    // Register keyboard and window listeners for the menu and clean them up when the layout changes.
    useEffect(() => {
        if (!menuOpen) return;
        const compact = window.matchMedia('(max-width: 56rem)');

        // Give keyboard users a way to dismiss the mobile menu.
        function closeOnEscape(event) {
            if (event.key === 'Escape' && compact.matches) {
                setMenuLocation(null);
                menuToggle.current?.focus();
            }
        }

        // Close the temporary menu when the screen layout changes.
        function closeOnResize(event) {
            if (!event.matches) setMenuLocation(null);
        }

        document.addEventListener('keydown', closeOnEscape);
        compact.addEventListener('change', closeOnResize);
        // Remove both listeners so reopening the menu does not accumulate duplicate event handlers.
        return () => {
            document.removeEventListener('keydown', closeOnEscape);
            compact.removeEventListener('change', closeOnResize);
        };
    }, [menuOpen]);

    // Remember the collapsed desktop sidebar preference across visits when browser storage is available.
    function toggleSidebar() {
        // Derive the next setting from the last one even when two clicks arrive close together.
        setCollapsed(previous => {
            const next = !previous;
            try { localStorage.setItem('sidebarCollapsed', String(next)); } catch { /* storage unavailable */ }
            return next;
        });
    }

    // Dismiss the mobile menu after a link is selected.
    function handleNavigation(event) {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        setMenuLocation(null);
        main.current?.focus({ preventScroll: true });
    }

    // Close the navigation and ask App to clear the login.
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
            {/* Signed-in users get the dashboard controls. Visitors get the public header. */}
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
                                {/* An unknown count is different from a confirmed zero, so wait for a successful badge request. */}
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
