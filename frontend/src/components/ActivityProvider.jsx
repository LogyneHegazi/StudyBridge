import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityContext } from './activityContext';

const API = 'http://localhost:3000/api';
const pollingInterval = 30_000;

// Counts shown around the app: requests waiting for the tutor and unread chat messages.
// Use the token to load tutor and chat counts, then share them with all nested pages.
export default function ActivityProvider({ token, children }) {
    // Keep the pending total, unread chat total and per-booking counts together for navigation and booking cards.
    const [pendingRequests, setPendingRequests] = useState(0);
    const [unreadChats, setUnreadChats] = useState(0);
    const [unreadByRequest, setUnreadByRequest] = useState({});

    // Read both badge endpoints together so navigation can refresh after a booking or chat action.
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

    // Refresh on a timer and clean up the listeners when this account leaves the page.
    useEffect(() => {
        if (!token) return;
        const initial = window.setTimeout(refreshActivity, 0);
        // Avoid refreshing a hidden tab until the user returns.
        const refreshWhileVisible = () => {
            if (document.visibilityState === 'visible') refreshActivity();
        };
        const timer = window.setInterval(refreshWhileVisible, pollingInterval);
        window.addEventListener('focus', refreshWhileVisible);
        // Remove timers and the focus listener to avoid polling again for a previous login.
        return () => {
            window.clearTimeout(initial);
            window.clearInterval(timer);
            window.removeEventListener('focus', refreshWhileVisible);
        };
    }, [refreshActivity, token]);

    // Reuse the context object until a value changes so consumers avoid unnecessary renders.
    const value = useMemo(
        () => ({ pendingRequests, unreadChats, unreadByRequest, refreshActivity }),
        [pendingRequests, unreadChats, unreadByRequest, refreshActivity]
    );
    return <ActivityContext.Provider value={value}>{children}</ActivityContext.Provider>;
}
