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

export default function Messages() {
    const { refreshActivity, unreadByRequest } = useActivity();
    const [conversations, setConversations] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [unreadOnly, setUnreadOnly] = useState(false);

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

    useEffect(() => {
        const controller = new AbortController();
        const start = window.setTimeout(() => {
            load(controller.signal);
            refreshActivity();
        }, 0);
        return () => {
            window.clearTimeout(start);
            controller.abort();
        };
    }, [load, refreshActivity]);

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
