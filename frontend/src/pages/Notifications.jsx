import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useNotifications } from '../components/notificationContext';
import Alert from '../components/ui/Alert';
import FormField from '../components/ui/FormField';
import Icon from '../components/ui/Icon';
import PageHeader from '../components/ui/PageHeader';
import PageState from '../components/ui/PageState';
import './Notifications.css';

const events = {
    SESSION_REQUESTED: { label: 'Requested', icon: 'inbox', tone: 'request', link: '/incoming-requests' },
    SESSION_ACCEPTED: { label: 'Accepted', icon: 'check', tone: 'positive', link: '/my-sessions' },
    SESSION_REJECTED: { label: 'Rejected', icon: 'close', tone: 'closed', link: '/my-sessions' },
    SESSION_COMPLETED: { label: 'Completed', icon: 'star', tone: 'positive', link: '/my-sessions' },
    SESSION_RESCHEDULED: { label: 'Rescheduled', icon: 'calendar', tone: 'request', link: '/incoming-requests' },
    SESSION_CANCELLED: { label: 'Cancelled', icon: 'close', tone: 'closed', link: '/incoming-requests' },
    SESSION_REMINDER: { label: 'Reminder', icon: 'clock', tone: 'reminder' },
    NEW_MESSAGE: { label: 'Message', icon: 'inbox', tone: 'request', link: 'chat' }
};
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function uniqueNotifications(rows) {
    const seen = new Set();
    return rows.filter(row => {
        if (seen.has(row._id)) return false;
        seen.add(row._id);
        return true;
    });
}

function failureMessage(error, fallback) {
    if (error.status === 404) return 'That notification is no longer available. Refresh to see the latest list.';
    if (error.status === 401) return 'Your sign-in has expired. Sign in again to view notifications.';
    return fallback;
}

function NotificationCard({ notification, busy, operation, onRead }) {
    const event = Object.hasOwn(events, notification.type)
        ? events[notification.type] : { label: 'Update', tone: 'request', icon: 'bell' };
    const unread = notification.readAt === null;
    const created = Date.parse(notification.createdAt);
    const link = event.link === 'chat' ? `/chat/${notification.sessionRequest}` : event.link;
    const linkLabel = event.link === 'chat' ? 'Open Chat' : link === '/my-sessions' ? 'My Sessions' : 'Incoming Requests';

    return (
        <article className={`ui-card notification-card${unread ? ' notification-card-unread' : ''}`}>
            <span className={`notification-icon notification-event-${event.tone}`}><Icon name={event.icon} /></span>
            <div className="notification-content">
                <div className="notification-meta">
                    <span className={`notification-event notification-event-${event.tone}`}>{event.label}</span>
                    <span className="notification-read-state">{unread ? 'Unread' : 'Read'}</span>
                    {Number.isFinite(created) && <time dateTime={notification.createdAt}>{dateFormat.format(created)}</time>}
                </div>
                <h2>{notification.title}</h2>
                <p>{notification.message}</p>
                {(link || unread) && (
                    <div className="ui-actions notification-card-actions">
                        {link && <Link className="ui-button ui-button--secondary" to={link}>
                            {linkLabel}
                        </Link>}
                        {unread && <button className="ui-button ui-button--outline" type="button" disabled={busy}
                            onClick={() => onRead(notification)}>
                            {operation === notification._id ? 'Marking as read…' : 'Mark as read'}
                        </button>}
                    </div>
                )}
            </div>
        </article>
    );
}

export default function Notifications() {
    const { unreadCount, expired, request, refreshCount } = useNotifications();
    const [items, setItems] = useState([]);
    const [filter, setFilter] = useState('all');
    const [nextCursor, setNextCursor] = useState(null);
    const [operation, setOperation] = useState('initial');
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [needsRefresh, setNeedsRefresh] = useState(false);
    const pending = useRef(null);

    const run = useCallback(async (name, task, fallback) => {
        if (pending.current) return;
        const controller = new AbortController();
        pending.current = controller;
        setOperation(name);
        setError('');
        setMessage('');
        try {
            await task(controller.signal);
        } catch (error) {
            if (!controller.signal.aborted) setError(failureMessage(error, fallback));
        } finally {
            if (pending.current === controller) {
                pending.current = null;
                setOperation(null);
            }
        }
    }, []);

    const loadPage = useCallback(async (cursor, signal) => {
        const query = new URLSearchParams({ limit: '20' });
        if (cursor) query.set('before', cursor);
        const result = await request(`?${query}`, { signal });
        signal.throwIfAborted();
        if (!Array.isArray(result.notifications)) throw new Error('Invalid notification list.');
        return result;
    }, [request]);

    const reload = useCallback(async (signal, oldestId) => {
        const rows = [];
        const cursors = new Set();
        let cursor = null;
        do {
            cursors.add(cursor);
            const page = await loadPage(cursor, signal);
            rows.push(...page.notifications);
            cursor = page.nextCursor;
            if (cursor && cursors.has(cursor)) throw new Error('Repeated notification cursor.');
        } while (cursor && oldestId && !rows.some(row => row._id === oldestId));
        signal.throwIfAborted();
        setItems(uniqueNotifications(rows));
        setNextCursor(cursor);
        setNeedsRefresh(false);
    }, [loadPage]);

    useEffect(() => {
        if (expired) return;
        const initial = window.setTimeout(() => {
            run('initial', signal => reload(signal), 'Could not load notifications. Use Refresh Notifications to try again.');
        }, 0);
        return () => {
            window.clearTimeout(initial);
            pending.current?.abort();
            pending.current = null;
        };
    }, [expired, reload, run]);

    function refresh() {
        run('refresh', async signal => {
            refreshCount();
            await reload(signal, items.at(-1)?._id);
        }, 'Could not refresh notifications. Try again.');
    }

    function loadMore() {
        run('more', async signal => {
            const page = await loadPage(nextCursor, signal);
            if (page.nextCursor === nextCursor) throw new Error('Repeated notification cursor.');
            setItems(previous => uniqueNotifications([...previous, ...page.notifications]));
            setNextCursor(page.nextCursor);
        }, 'Could not load more notifications. Try again or refresh the list.');
    }

    function markRead(notification) {
        if (notification.readAt !== null || needsRefresh) return;
        saveRead(notification._id, async (result, signal) => {
            if (result.notification?._id !== notification._id || !result.notification.readAt) {
                throw new Error('Invalid mark-as-read response.');
            }
            signal.throwIfAborted();
            setItems(previous => previous.map(item => item._id === notification._id
                ? { ...item, readAt: result.notification.readAt } : item));
            setMessage('Notification marked as read.');
        });
    }

    function markAllRead() {
        if (needsRefresh) return;
        saveRead('all', async (result, signal) => {
            setMessage(result.updatedCount ? 'Notifications marked as read.' : 'No unread notifications needed updating.');
            setNeedsRefresh(true);
            await reload(signal, items.at(-1)?._id);
        });
    }

    function saveRead(id, onSaved) {
        const path = id === 'all' ? '/read-all' : `/${id}/read`;
        run(id, async signal => {
            let result;
            try {
                result = await request(path, { method: 'PATCH', signal });
                signal.throwIfAborted();
            } catch (error) {
                if (!signal.aborted && error.status !== 401) {
                    refreshCount({ replace: true });
                    try {
                        await reload(signal, items.at(-1)?._id);
                    } catch {
                        if (!signal.aborted) setNeedsRefresh(true);
                    }
                }
                throw error;
            }
            refreshCount({ replace: true });
            try {
                await onSaved(result, signal);
            } catch (error) {
                if (!signal.aborted && error.status !== 401) {
                    setNeedsRefresh(true);
                    setError('The read update was confirmed, but the list could not be updated. Refresh Notifications to see the latest state.');
                }
            }
        }, 'Could not confirm the read update. Review the current list before trying again.');
    }

    const busy = Boolean(operation);
    const hasUnread = unreadCount > 0 || items.some(item => item.readAt === null);

    const visibleItems = items.filter(item => filter === 'all' || (filter === 'unread') === (item.readAt === null));

    return (
        <div className="notifications-page">
            <PageHeader title="Notifications" description="Keep up with booking requests, session updates, and reminders." />
            {expired ? (
                <PageState kind="error" title="Your sign-in has expired"
                    description="Sign in again to view notifications." action={<Link to="/login">Log in</Link>} />
            ) : (
                <>
                    <div className="ui-panel notification-toolbar">
                        <p className="notification-count">
                            {unreadCount === null ? 'Unread count unavailable' : `${unreadCount} unread`}
                        </p>
                        <FormField label="Filter notifications">
                            <select value={filter} onChange={event => setFilter(event.target.value)}>
                                <option value="all">All</option>
                                <option value="unread">Unread</option>
                                <option value="read">Read</option>
                            </select>
                        </FormField>
                        <div className="ui-actions">
                            <button className="ui-button ui-button--outline" type="button" onClick={refresh} disabled={busy}>
                                {operation === 'refresh' ? 'Refreshing…' : 'Refresh Notifications'}
                            </button>
                            <button className="ui-button" type="button" onClick={markAllRead} disabled={busy || needsRefresh || !hasUnread}>
                                {operation === 'all' ? 'Marking all as read…' : 'Mark All as Read'}
                            </button>
                        </div>
                    </div>
                    <div className="notification-feedback">
                        {error && <Alert tone="error">{error}</Alert>}
                        {message && <Alert tone="success">{message}</Alert>}
                    </div>
                    {operation === 'initial' && <PageState kind="loading" title="Loading notifications…" />}
                    {!busy && !error && visibleItems.length === 0 && (
                        <PageState title={filter === 'all' ? 'You have no notifications yet' : `No ${filter} notifications in this list`}
                            description={nextCursor && filter !== 'all' ? 'Load more to check older notifications.' : undefined} />
                    )}
                    <div className="notification-list">
                        {visibleItems.map(notification => (
                            <NotificationCard key={notification._id} notification={notification}
                                busy={busy || needsRefresh} operation={operation} onRead={markRead} />
                        ))}
                    </div>
                    {nextCursor && (
                        <button className="ui-button ui-button--outline notification-more" type="button"
                            onClick={loadMore} disabled={busy || needsRefresh}>
                            {operation === 'more' ? 'Loading more…' : 'Load More'}
                        </button>
                    )}
                </>
            )}
        </div>
    );
}
