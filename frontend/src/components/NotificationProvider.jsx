import { useCallback, useEffect, useRef, useState } from 'react';
import { NotificationContext } from './notificationContext';

const baseUrl = 'http://localhost:3000/api/notifications';
const pollingInterval = 30_000;

export default function NotificationProvider({ token, children }) {
    const [unreadCount, setUnreadCount] = useState(null);
    const [expired, setExpired] = useState(false);
    const countRequest = useRef(null);
    const sessionExpired = useRef(false);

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

    const refreshCount = useCallback(async ({ replace = false } = {}) => {
        if (!token || sessionExpired.current || (countRequest.current && !replace)) return;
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

    useEffect(() => {
        if (!token || expired) return;
        const initial = window.setTimeout(refreshCount, 0);
        const refreshWhileVisible = () => {
            if (document.visibilityState === 'visible') refreshCount();
        };
        const timer = window.setInterval(refreshWhileVisible, pollingInterval);
        window.addEventListener('focus', refreshWhileVisible);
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
