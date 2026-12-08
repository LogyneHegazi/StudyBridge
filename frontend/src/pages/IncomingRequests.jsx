
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import './IncomingRequests.css';

const requestsUrl = 'http://localhost:3000/api/session-requests';
const statuses = ['All', 'Pending', 'Accepted', 'Rejected', 'Completed', 'Cancelled'];
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const actions = {
    Accepted: { label: 'Accept', progress: 'Accepting…', className: 'accept-button' },
    Rejected: { label: 'Reject', progress: 'Rejecting…', className: 'reject-button' },
    Completed: { label: 'Mark as Completed', progress: 'Completing…', className: 'complete-button' }
};

const readClock = () => Date.now();

function getSchedule(request) {
    const start = typeof request.scheduledAt === 'string' ? Date.parse(request.scheduledAt) : NaN;
    const end = typeof request.scheduledEndAt === 'string' ? Date.parse(request.scheduledEndAt) : NaN;
    return { start, end, verified: Number.isFinite(start) && Number.isFinite(end) && end > start };
}

function unavailableReason(request, now) {
    const { start, end, verified } = getSchedule(request);

    if (!verified) {
        return 'The scheduled time could not be verified.';
    }

    if (request.status === 'Pending' && now >= start) {
        return 'The scheduled start has passed. You can still reject this request.';
    }

    if (request.status === 'Accepted' && now < end) {
        return 'You can mark this session as completed once it ends.';
    }

    return '';
}

function useScheduleClock(requests, now, setNow) {
    useEffect(() => {
        let next = Infinity;

        for (const request of requests) {
            const { start, end, verified } = getSchedule(request);
            const boundary = request.status === 'Pending' ? start : end;

            if (verified && ['Pending', 'Accepted'].includes(request.status) && boundary > now) {
                next = Math.min(next, boundary);
            }
        }

        if (!Number.isFinite(next)) return;

        const syncTime = () => setNow(Date.now());

        const timer = window.setTimeout(
            syncTime,
            Math.max(0, Math.min(next - Date.now(), 2_147_483_647))
        );

        window.addEventListener('focus', syncTime);
        document.addEventListener('visibilitychange', syncTime);

        return () => {
            window.clearTimeout(timer);
            window.removeEventListener('focus', syncTime);
            document.removeEventListener('visibilitychange', syncTime);
        };
    }, [requests, now, setNow]);
}

function responseError(status, message) {
    switch (status) {
        case 400: return message || 'This status change is invalid.';
        case 401: return 'Your sign-in has expired. Sign in again to manage requests.';
        case 403: return 'You are not authorized to manage this request.';
        case 404: return message || 'This request or listing is no longer available.';
        case 409: return message || 'This request has changed or conflicts with another booking.';
        case 503: return 'The server could not confirm the booking update.';
        default: return 'The server could not confirm the update because of an unexpected error.';
    }
}

function RequestCard({ request, now, busy, operation, onUpdate }) {
    const { start, end, verified } = getSchedule(request);
    const canReject = request.status === 'Pending';
    const canComplete = request.status === 'Accepted';
    const blocker = unavailableReason(request, now);
    const warning = canReject || canComplete ? blocker : !verified && blocker;
    const warningId = `schedule-${request._id}`;

    function actionButton(status, unavailable = false) {
        const action = actions[status];
        const running = operation?.id === request._id && operation.status === status;

        return (
            <button
                type="button"
                className={action.className}
                disabled={busy || unavailable}
                aria-describedby={unavailable ? warningId : undefined}
                onClick={() => onUpdate(request, status)}
            >
                {running ? action.progress : action.label}
            </button>
        );
    }

    return (
        <article className="request-card">
            <h2>{request.listing?.title || 'Tutoring session'}</h2>
            <p>Student: {request.student?.name || 'Student unavailable'}</p>
            <p>Email: {request.student?.email || 'Unavailable'}</p>
            <p>Subject: {request.listing?.subject || 'Unavailable'}</p>
            <p>Mode: {request.listing?.mode || 'Unavailable'}</p>
            <p>Scheduled start: {Number.isFinite(start) ? dateFormat.format(start) : 'Unavailable'}</p>
            <p>Scheduled end: {verified ? dateFormat.format(end) : 'Unavailable'}</p>
            <p>Message: {request.message || 'No message'}</p>

            <span className={`request-status ${request.status?.toLowerCase() ?? ''}`}>
                {request.status || 'Unknown'}
            </span>

            {/* Open the conversation with this student */}
            <div style={{ marginTop: '12px', marginBottom: '12px' }}>
                <Link
                    to={`/chat/${request._id}`}
                    className="message-button"
                >
                    Message Student
                </Link>
            </div>

            {warning && <p id={warningId} className="request-warning">{warning}</p>}

            {(canReject || canComplete) && (
                <div className="request-actions">
                    {canReject && actionButton('Accepted', Boolean(blocker))}
                    {canReject && actionButton('Rejected')}
                    {canComplete && actionButton('Completed', Boolean(blocker))}
                </div>
            )}
        </article>
    );
}

function IncomingRequests() {
    const [requests, setRequests] = useState([]);
    const [filter, setFilter] = useState('All');
    const [now, setNow] = useState(Date.now);
    const [loading, setLoading] = useState(true);
    const [operation, setOperation] = useState(null);
    const [needsRefresh, setNeedsRefresh] = useState(true);
    const [error, setError] = useState('');
    const [refreshError, setRefreshError] = useState('');
    const [message, setMessage] = useState('');

    const activeOperation = useRef(null);
    const token = localStorage.getItem('token');

    useScheduleClock(requests, now, setNow);

    const loadRequests = useCallback(async (controller, afterUpdate = false) => {
        setRefreshError('');

        let problem = 'Could not reload incoming requests. Use Refresh Requests to try again.';

        try {
            const response = await fetch(`${requestsUrl}/incoming`, {
                headers: { Authorization: `Bearer ${token}` },
                signal: controller.signal,
                cache: 'no-store'
            });

            if (!response.ok) {
                if ([401, 403].includes(response.status) && activeOperation.current === controller) {
                    setRequests([]);
                }

                if (response.status === 401) problem = responseError(401);
                if (response.status === 403) problem = 'You are not authorized to view incoming requests.';

                throw new Error(problem);
            }

            const data = await response.json();

            if (!Array.isArray(data.requests)) throw new Error(problem);
            if (activeOperation.current !== controller) return false;

            setRequests(data.requests);
            setNow(Date.now());
            setNeedsRefresh(false);

            return true;
        } catch {
            if (activeOperation.current === controller) {
                setNeedsRefresh(true);
                setRefreshError(afterUpdate
                    ? `The latest request state could not be verified. ${problem}`
                    : problem);
            }

            return false;
        }
    }, [token]);

    const refresh = useCallback(async () => {
        if (activeOperation.current) return;

        const controller = new AbortController();
        activeOperation.current = controller;

        setOperation({ type: 'refresh' });

        await loadRequests(controller);

        if (activeOperation.current === controller) {
            activeOperation.current = null;
            setOperation(null);
            setLoading(false);
        }
    }, [loadRequests]);

    useEffect(() => {
        refresh();

        return () => {
            const controller = activeOperation.current;
            activeOperation.current = null;
            controller?.abort();
        };
    }, [refresh]);

    async function updateStatus(request, status) {
        if (activeOperation.current || needsRefresh) return;

        const clickedAt = readClock();

        if (status !== 'Rejected' && unavailableReason(request, clickedAt)) {
            setNow(clickedAt);
            return;
        }

        const controller = new AbortController();
        activeOperation.current = controller;

        setOperation({ type: 'update', id: request._id, status });
        setError('');
        setMessage('');

        try {
            const response = await fetch(`${requestsUrl}/${request._id}/status`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`
                },
                body: JSON.stringify({
                    status,
                    expectedSlotId: request.slotId,
                    expectedStatus: request.status,
                    expectedVersion: request.version
                }),
                signal: controller.signal
            });

            const data = await response.json().catch(() => null);

            if (activeOperation.current !== controller) return;

            if (response.ok && data?.request?.status === status) {
                setMessage(data.message || 'The request status was updated.');
                await loadRequests(controller, true);
            } else if ([400, 401, 403, 404, 409].includes(response.status)) {
                setError(responseError(response.status, data?.message));

                if ([400, 404, 409].includes(response.status)) {
                    await loadRequests(controller, true);
                }

                if (response.status === 401) {
                    setRequests([]);
                    setNeedsRefresh(true);
                }
            } else {
                await reconcileUncertainUpdate(controller, responseError(response.status));
            }
        } catch {
            if (activeOperation.current === controller) {
                await reconcileUncertainUpdate(
                    controller,
                    'The connection was interrupted and the booking update could not be confirmed.'
                );
            }
        } finally {
            if (activeOperation.current === controller) {
                activeOperation.current = null;
                setOperation(null);
            }
        }
    }

    async function reconcileUncertainUpdate(controller, explanation) {
        setError(explanation);

        const refreshed = await loadRequests(controller, true);

        if (refreshed && activeOperation.current === controller) {
            setError(`${explanation} The dashboard was refreshed. Review the current status before taking another action.`);
        }
    }

    const busy = Boolean(operation);
    const filteredRequests = requests.filter(
        request => filter === 'All' || request.status === filter
    );

    return (
        <div className="incoming-requests">
            <h1>Incoming Requests</h1>
            <p>Manage your tutoring session requests.</p>

            {error && <p className="request-error" role="alert">{error}</p>}
            {refreshError && <p className="request-error" role="alert">{refreshError}</p>}
            {message && <p className="request-success" role="status">{message}</p>}

            <div className="request-summary">
                {['Pending', 'Accepted', 'Completed'].map(status => (
                    <div key={status}>
                        <h3>{status}</h3>
                        <p>{requests.filter(request => request.status === status).length}</p>
                    </div>
                ))}
            </div>

            <div className="request-toolbar">
                <div className="request-filter">
                    <label htmlFor="status-filter">Filter by status:</label>
                    <select
                        id="status-filter"
                        value={filter}
                        onChange={event => setFilter(event.target.value)}
                    >
                        {statuses.map(status => <option key={status}>{status}</option>)}
                    </select>
                </div>

                <button
                    type="button"
                    className="refresh-button"
                    disabled={busy}
                    onClick={refresh}
                >
                    {operation?.type === 'refresh' && !loading ? 'Refreshing…' : 'Refresh Requests'}
                </button>
            </div>

            {loading && <p role="status">Loading requests...</p>}

            {!loading && !needsRefresh && filteredRequests.length === 0 && (
                <p>No incoming requests found.</p>
            )}

            {filteredRequests.map(request => (
                <RequestCard
                    key={request._id}
                    request={request}
                    now={now}
                    busy={busy || needsRefresh}
                    operation={operation}
                    onUpdate={updateStatus}
                />
            ))}
        </div>
    );
}

export default IncomingRequests;

