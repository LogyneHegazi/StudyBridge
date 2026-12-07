import { Link, useNavigate } from 'react-router-dom';
import { useNotifications } from './notificationContext';

function Header({ user, onLogout }) {
  const navigate = useNavigate();
  const { unreadCount } = useNotifications();

  const handleLogout = () => {
    onLogout();
    navigate('/login');
  };

  return (
    <header style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px', padding: '15px 20px', borderBottom: '1px solid #444', fontFamily: 'sans-serif' }}>
      <Link to="/" style={{ fontWeight: 'bold', fontSize: '20px', textDecoration: 'none' }}>
        Study Bridge
      </Link>

      <nav style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 15px' }}>
        {user ? (
          <>
            <Link to="/browse-listings">Browse Listings</Link>

            <Link to="/my-sessions">My Sessions</Link>

            <Link to="/create-listing">Create Listing</Link>

            <Link to="/my-listings">My Listings</Link>

            <Link to="/incoming-requests">Incoming Requests</Link>

            <Link to="/profile">Profile</Link>

            <Link to="/my-reviews">My Reviews</Link>

            <Link
              to="/notifications"
              className="header-notifications"
              aria-label={unreadCount === null ? 'Notifications' : `Notifications, ${unreadCount} unread`}
            >
              Notifications
              {unreadCount !== null && <span className="header-notification-count" aria-hidden="true">{unreadCount}</span>}
            </Link>

            <span>Hi, {user.name}</span>

            <button onClick={handleLogout} style={{ padding: '6px 12px' }}>
              Log out
            </button>
          </>
        ) : (
          <>
            <Link to="/login">Log in</Link>
            <Link to="/register">Register</Link>
          </>
        )}
      </nav>
    </header>
  );
}

export default Header;
