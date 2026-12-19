import { Navigate } from 'react-router-dom';

// Render the nested page for a signed-in user or send a visitor to login. The API checks access separately.
function ProtectedRoute({ user, children }) {
  const token = localStorage.getItem('token');

  // No user or no token means the person is not logged in
  if (!user || !token) {
    return <Navigate to="/login" />;
  }
  return children;
}

export default ProtectedRoute;
