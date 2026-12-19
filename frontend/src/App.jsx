
import { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';

import AppLayout from './components/layout/AppLayout';
import NotificationProvider from './components/NotificationProvider';
import ActivityProvider from './components/ActivityProvider';
import Messages from './pages/Messages';
import ProtectedRoute from './components/ProtectedRoute';

import Home from './pages/Home';
import Register from './pages/Register';
import Login from './pages/Login';
import Profile from './pages/Profile';

import CreateListing from './pages/CreateListing';
import MyListings from './pages/MyListings';

import MyReviews from './pages/MyReviews';
import WriteReview from './pages/WriteReview';

import BrowseListings from './pages/BrowseListings';
import MySessions from './pages/MySessions';
import Notifications from './pages/Notifications';
import IncomingRequests from './pages/IncomingRequests';
import Chat from './pages/Chat';
import TutorProfile from './pages/TutorProfile';

import { getSavedUser, saveLogin, clearLogin, authHeader, handleExpiredLogin } from './services/auth';


// Keep the signed-in user above the routes so every page sees the same login state.
function App() {
    // Who is logged in. getSavedUser() also clears a broken or half saved login
    const [user, setUser] = useState(getSavedUser);
    const token = user ? localStorage.getItem('token') : null;

    // Save the authenticated account and update React so protected pages become available.
    const handleLogin = (userData, token) => {
        saveLogin(userData, token);
        setUser(userData);
    };

    // Clear the saved login and reset the user shown by the application.
    const handleLogout = () => {
        clearLogin();
        setUser(null);
    };

    // Listen for login changes from other tabs and remove the listener when App unmounts.
    useEffect(() => {
        // Recheck the browser's saved account when another tab changes the login.
        function syncStoredUser(event) {
            if (event.key === 'token' || event.key === 'user' || event.key === null) {
                setUser(getSavedUser());
            }
        }

        window.addEventListener('storage', syncStoredUser);

        return () => window.removeEventListener('storage', syncStoredUser);
    }, []);

    // Ask the backend "who am I?" when the app opens, then every minute.
    // If the token has expired, handleExpiredLogin clears everything
    // and sends the user to the login page, whatever page they are on.
    // Restart this check when the active user changes so a logged-out page has no polling timer.
    useEffect(() => {
        if (!user) {
            return;
        }

        // Ask the API to validate the saved session before continuing to rely on it.
        function checkLogin() {
            fetch('http://localhost:3000/api/auth/me', { headers: authHeader() })
                .then((res) => handleExpiredLogin(res))
                .catch(() => {
                    // Server not reachable: keep the user logged in for now.
                });
        }

        checkLogin();
        const timer = setInterval(checkLogin, 60000); // 60000 ms = 1 minute

        return () => clearInterval(timer); // stop checking after log out
    }, [user]);

    const app = (
        <BrowserRouter>
            <AppLayout user={user} onLogout={handleLogout}>
                {/* React Router chooses the matching page here. ProtectedRoute checks login before rendering private pages. */}
                <Routes>
                    <Route path="/" element={<Home user={user} />} />

                    <Route
                        path="/register"
                        element={<Register onLogin={handleLogin} />}
                    />

                    <Route
                        path="/login"
                        element={<Login onLogin={handleLogin} />}
                    />

                    <Route
                        path="/profile"
                        element={
                            <ProtectedRoute user={user}>
                                <Profile />
                            </ProtectedRoute>
                        }
                    />

                    <Route
                        path="/create-listing"
                        element={
                            <ProtectedRoute user={user}>
                                <CreateListing />
                            </ProtectedRoute>
                        }
                    />

                    <Route
                        path="/my-listings"
                        element={
                            <ProtectedRoute user={user}>
                                <MyListings />
                            </ProtectedRoute>
                        }
                    />

                    <Route
                        path="/browse-listings"
                        element={
                            <ProtectedRoute user={user}>
                                <BrowseListings />
                            </ProtectedRoute>
                        }
                    />

                    <Route
                        path="/my-sessions"
                        element={
                            <ProtectedRoute user={user}>
                                <MySessions />
                            </ProtectedRoute>
                        }
                    />

                    <Route
                        path="/my-reviews"
                        element={
                            <ProtectedRoute user={user}>
                                <MyReviews />
                            </ProtectedRoute>
                        }
                    />

                    <Route
                        path="/notifications"
                        element={
                            <ProtectedRoute user={user}>
                                <Notifications />
                            </ProtectedRoute>
                        }
                    />

                    <Route
                        path="/review/:sessionId/:tutorId"
                        element={
                            <ProtectedRoute user={user}>
                                <WriteReview />
                            </ProtectedRoute>
                        }
                    />

                    <Route
                        path="/incoming-requests"
                        element={
                            <ProtectedRoute user={user}>
                                <IncomingRequests />
                            </ProtectedRoute>
                        }
                    />

                    {/* Public tutor profile, opened from a listing */}
                    <Route
                        path="/tutors/:id"
                        element={
                            <ProtectedRoute user={user}>
                                <TutorProfile />
                            </ProtectedRoute>
                        }
                    />

                    {/* Inbox of all conversations */}
                    <Route
                        path="/messages"
                        element={
                            <ProtectedRoute user={user}>
                                <Messages />
                            </ProtectedRoute>
                        }
                    />

                    {/* Real-time messaging */}
                    <Route
                        path="/chat/:sessionRequestId"
                        element={
                            <ProtectedRoute user={user}>
                                <Chat />
                            </ProtectedRoute>
                        }
                    />
                </Routes>
            </AppLayout>
        </BrowserRouter>
    );

    // Key both providers by the token so switching accounts starts with fresh counts and requests.
    return (
        <NotificationProvider key={token} token={token}>
            <ActivityProvider key={token} token={token}>
                {app}
            </ActivityProvider>
        </NotificationProvider>
    );
}

export default App;

