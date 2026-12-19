import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { TutorAvatar } from '../components/listings/ListingMeta';
import { useActivity } from '../components/activityContext';
import PageHeader from '../components/ui/PageHeader';
import PageState from '../components/ui/PageState';
import { authHeader, handleExpiredLogin } from '../services/auth';
import StatusBadge from '../components/ui/StatusBadge';
import './Messages.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

// Display conversation previews and let the user narrow the inbox to chats with unread messages.
export default function Messages() {
    const { refreshActivity, unreadByRequest } = useActivity();
    // Keep the full inbox even when the unread-only view hides some rows.
    const [conversations, setConversations] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [unreadOnly, setUnreadOnly] = useState(false);

    // Fetch the signed-in user's conversations without keeping a cancelled page request alive.
    const load = useCallback(async signal => {
        try {
            const response = await fetch('http://localhost:3000/api/messages/conversations', { headers: authHeader(), signal });
            if (handleExpiredLogin(response)) return;
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Could not load your messages.');
            setConversations(data.conversations ?? []);
            setError('');
        } catch (err) {
            if (!signal.aborted) setError(err.message);
        } finally {
            if (!signal.aborted) setLoading(false);
        }
    }, []);

    // Refresh the inbox while this screen is active and stop background work when it closes.
    useEffect(() => {
        const controller = new AbortController();
        // Start the inbox read and update the shared badge when this screen opens.
        const start = window.setTimeout(() => {
            load(controller.signal);
            refreshActivity();
        }, 0);
        // Cancel both a scheduled start and any read already in progress.
        return () => {
            window.clearTimeout(start);
            controller.abort();
        };
    }, [load, refreshActivity]);

    // Apply the unread switch locally so it can be reversed without losing conversations.
    const shown = conversations.filter(item => !unreadOnly || (unreadByRequest[item.sessionRequestId] ?? item.unreadCount) > 0);

    return (
        <div className="messages-page">
            <PageHeader title="Messages" description="Every conversation with your tutors and students, newest first." />
            {loading && <PageState kind="loading" title="Loading messages…" />}
            {error && <PageState kind="error" title="Could not load messages" description={error} />}
            {!loading && !error && (
                <>
                    <label className="messages-filter">
                        <input type="checkbox" checked={unreadOnly} onChange={event => setUnreadOnly(event.target.checked)} />
                        Show unread only
                    </label>
                    {shown.length === 0 && (
                        <PageState title={unreadOnly ? 'No unread messages' : 'No conversations yet'}
                            description={unreadOnly ? undefined : 'Open a session and choose Message Tutor or Message Student to start one.'} />
                    )}
                    <ul className="messages-list">
                        {/* Each preview links to a booking, which the chat page resolves to an authorized room. */}
                        {shown.map(item => (
                            <li key={item.conversationId}>
                                <Link to={`/chat/${item.sessionRequestId}`} className="ui-card messages-item"
                                    data-unread={item.unreadCount > 0}
                                    state={{ participantName: item.otherName, listingTitle: item.listingTitle, from: '/messages' }}>
                                    <TutorAvatar name={item.otherName} />
                                    <div className="messages-body">
                                        <div className="messages-top">
                                            <strong>{item.otherName}</strong>
                                            <span className="messages-role">{item.role === 'tutor' ? 'Your student' : 'Your tutor'}</span>
                                            <time dateTime={item.lastMessageAt}>{dateFormat.format(new Date(item.lastMessageAt))}</time>
                                        </div>
                                        <p className="messages-topic">{item.listingTitle} <StatusBadge status={item.status} /></p>
                                        <p className="messages-preview">{item.lastFromMe ? 'You: ' : ''}{item.lastMessage}</p>
                                    </div>
                                    {item.unreadCount > 0 && (
                                        <span className="chat-unread-dot" aria-label={`${item.unreadCount} unread`}>{item.unreadCount}</span>
                                    )}
                                </Link>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </div>
    );
}
