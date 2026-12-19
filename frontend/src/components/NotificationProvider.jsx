import { useCallback, useEffect, useRef, useState } from 'react';
import { NotificationContext } from './notificationContext';

const baseUrl = 'http://localhost:3000/api/notifications';
const pollingInterval = 30_000;

// Share alert requests and an unread count with children using the current login token.
export default function NotificationProvider({ token, children }) {
    // Use null while the count is unknown. The expired flag tells the inbox to ask for a new login.
    const [unreadCount, setUnreadCount] = useState(null);
    const [expired, setExpired] = useState(false);
    // Refs keep the current request and expiry flag between renders without triggering extra redraws.
    const countRequest = useRef(null);
    const sessionExpired = useRef(false);

    // Attach the token to notification requests and handle expired sessions in one place.
    const request = useCallback(async (path = '', options = {}) => {
        if (!token || sessionExpired.current || localStorage.getItem('token') !== token) {
            throw Object.assign(new Error('Sign in again to view notifications.'), { status: 401 });
        }
        const response = await fetch(baseUrl + path, {
            ...options,
            cache: 'no-store',
            headers: { Authorization: `Bearer ${token}` }
        });
        options.signal?.throwIfAborted();
        // Stop polling on a rejected token only if this response belongs to the current login.
        if (response.status === 401 && localStorage.getItem('token') === token) {
            sessionExpired.current = true;
            countRequest.current?.abort();
            setUnreadCount(null);
            setExpired(true);
        }
        if (!response.ok) {
            throw Object.assign(new Error('The notification request failed.'), { status: response.status });
        }
        const data = await response.json();
        options.signal?.throwIfAborted();
        if (localStorage.getItem('token') !== token || sessionExpired.current) {
            throw Object.assign(new Error('Sign in again to view notifications.'), { status: 401 });
        }
        return data;
    }, [token]);

    // Keep the badge current while preventing an older response from replacing a newer count.
    const refreshCount = useCallback(async ({ replace = false } = {}) => {
        if (!token || sessionExpired.current || (countRequest.current && !replace)) return;
        // Abort a superseded count request so its result cannot undo a newer badge update.
        countRequest.current?.abort();
        const controller = new AbortController();
        countRequest.current = controller;
        try {
            const { unreadCount: count } = await request('/unread-count', { signal: controller.signal });
            if (countRequest.current === controller && !controller.signal.aborted &&
                Number.isSafeInteger(count) && count >= 0) {
                setUnreadCount(count);
            }
        } catch {
            // Keep the last confirmed count on a temporary failure.
        } finally {
            if (countRequest.current === controller) countRequest.current = null;
        }
    }, [request, token]);

    // Start the badge refresh cycle for this login and release its resources on cleanup.
    useEffect(() => {
        if (!token || expired) return;
        const initial = window.setTimeout(refreshCount, 0);
        // Avoid refreshing a hidden tab until the user returns.
        const refreshWhileVisible = () => {
            if (document.visibilityState === 'visible') refreshCount();
        };
        const timer = window.setInterval(refreshWhileVisible, pollingInterval);
        window.addEventListener('focus', refreshWhileVisible);
        // Stop pending work when the provider unmounts so a delayed count cannot update the next account.
        return () => {
            window.clearTimeout(initial);
            window.clearInterval(timer);
            window.removeEventListener('focus', refreshWhileVisible);
            countRequest.current?.abort();
            countRequest.current = null;
        };
    }, [expired, refreshCount, token]);

    return (
        <NotificationContext.Provider value={{ unreadCount, expired, request, refreshCount }}>
            {children}
        </NotificationContext.Provider>
    );
}
