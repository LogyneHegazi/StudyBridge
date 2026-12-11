import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityContext } from './activityContext';

const API = 'http://localhost:3000/api';
const pollingInterval = 30_000;

// Counts shown around the app: requests waiting for the tutor and unread chat messages.
export default function ActivityProvider({ token, children }) {
    const [pendingRequests, setPendingRequests] = useState(0);
    const [unreadChats, setUnreadChats] = useState(0);
    const [unreadByRequest, setUnreadByRequest] = useState({});

    const refreshActivity = useCallback(async () => {
        if (!token) return;
        const options = { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } };
        try {
            const [pending, unread] = await Promise.all([
                fetch(`${API}/session-requests/incoming-count`, options).then(res => (res.ok ? res.json() : null)),
                fetch(`${API}/messages/unread-summary`, options).then(res => (res.ok ? res.json() : null))
            ]);
            if (pending && Number.isSafeInteger(pending.pending)) setPendingRequests(pending.pending);
            if (unread && Number.isSafeInteger(unread.chats)) {
                setUnreadChats(unread.chats);
                setUnreadByRequest(unread.byRequest ?? {});
            }
        } catch {
            // Keep the last known counts on a temporary failure.
        }
    }, [token]);

    useEffect(() => {
        if (!token) return;
        const initial = window.setTimeout(refreshActivity, 0);
        const refreshWhileVisible = () => {
            if (document.visibilityState === 'visible') refreshActivity();
        };
        const timer = window.setInterval(refreshWhileVisible, pollingInterval);
        window.addEventListener('focus', refreshWhileVisible);
        return () => {
            window.clearTimeout(initial);
            window.clearInterval(timer);
            window.removeEventListener('focus', refreshWhileVisible);
        };
    }, [refreshActivity, token]);

    const value = useMemo(
        () => ({ pendingRequests, unreadChats, unreadByRequest, refreshActivity }),
        [pendingRequests, unreadChats, unreadByRequest, refreshActivity]
    );
    return <ActivityContext.Provider value={value}>{children}</ActivityContext.Provider>;
}
