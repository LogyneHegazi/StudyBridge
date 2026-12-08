
import { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';

import Header from './components/Header';
import NotificationProvider from './components/NotificationProvider';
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

import './App.css';

function readStoredUser() {
    try {
        return localStorage.getItem('token')
            ? JSON.parse(localStorage.getItem('user'))
            : null;
    } catch {
        return null;
    }
}

function App() {
    const [user, setUser] = useState(readStoredUser);
    const token = user ? localStorage.getItem('token') : null;

    const handleLogin = (userData, token) => {
        localStorage.setItem('token', token);
        localStorage.setItem('user', JSON.stringify(userData));
        setUser(userData);
    };

    const handleLogout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        setUser(null);
    };

    useEffect(() => {
        function syncStoredUser(event) {
            if (event.key === 'token' || event.key === 'user' || event.key === null) {
                setUser(readStoredUser());
            }
        }

        window.addEventListener('storage', syncStoredUser);

        return () => window.removeEventListener('storage', syncStoredUser);
    }, []);

    // Check whether the saved token is still valid.
    useEffect(() => {
        const token = localStorage.getItem('token');

        if (!token) {
            return;
        }

        fetch('http://localhost:3000/api/auth/me', {
            headers: { Authorization: `Bearer ${token}` }
        })
            .then((res) => {
                if (res.status === 401 && localStorage.getItem('token') === token) {
                    handleLogout();
                }
            })
            .catch(() => {
                // Server not reachable: keep the user logged in for now.
            });
    }, []);

    const app = (
        <BrowserRouter>
            <Header user={user} onLogout={handleLogout} />

            <Routes>
                <Route path="/" element={<Home />} />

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
        </BrowserRouter>
    );

    return (
        <NotificationProvider key={token} token={token}>
            {app}
        </NotificationProvider>
    );
}

export default App;

