
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import BookingDetails from '../components/booking/BookingDetails';
import BookingSummary from '../components/booking/BookingSummary';
import Alert from '../components/ui/Alert';
import FormField from '../components/ui/FormField';
import PageHeader from '../components/ui/PageHeader';
import PageState from '../components/ui/PageState';
import PriceTag from '../components/payments/PriceTag';
import { useActivity } from '../components/activityContext';
import './Booking.css';
import './IncomingRequests.css';

const requestsUrl = 'http://localhost:3000/api/session-requests';
const statuses = ['All', 'Pending', 'Accepted', 'Rejected', 'Completed', 'Cancelled'];

const actions = {
    Accepted: { label: 'Accept', progress: 'Accepting…', className: 'ui-button booking-action-positive' },
    Rejected: { label: 'Reject', progress: 'Rejecting…', className: 'ui-button ui-button--destructive' },
    Completed: { label: 'Mark as Completed', progress: 'Completing…', className: 'ui-button' }
};

// Get a fresh time for deciding whether a booking action is still available.
const readClock = () => Date.now();

// Parse the stored dates and flag missing or reversed times before enabling time-sensitive actions.
function getSchedule(request) {
    const start = typeof request.scheduledAt === 'string' ? Date.parse(request.scheduledAt) : NaN;
    const end = typeof request.scheduledEndAt === 'string' ? Date.parse(request.scheduledEndAt) : NaN;
    return { start, end, verified: Number.isFinite(start) && Number.isFinite(end) && end > start };
}

// Explain why a tutor cannot yet complete a lesson or can no longer accept a request.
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

// Arrange a redraw at the next booking boundary so the buttons change even without a click.
function useScheduleClock(requests, now, setNow) {
    // Recalculate the next wake-up time whenever the queue or the displayed clock changes.
    useEffect(() => {
        let next = Infinity;

        // Pending requests change at their start. Accepted lessons become completable at their end.
        for (const request of requests) {
            const { start, end, verified } = getSchedule(request);
            const boundary = request.status === 'Pending' ? start : end;

            if (verified && ['Pending', 'Accepted'].includes(request.status) && boundary > now) {
                next = Math.min(next, boundary);
            }
        }

        if (!Number.isFinite(next)) return;

        // Refresh the stored clock when the timer fires or the user returns to the tab.
        const syncTime = () => setNow(Date.now());

        // Schedule one wake-up near the next change instead of redrawing every second.
        const timer = window.setTimeout(
            syncTime,
            Math.max(0, Math.min(next - Date.now(), 2_147_483_647))
        );

        window.addEventListener('focus', syncTime);
        document.addEventListener('visibilitychange', syncTime);

        // Cancel the timer and listeners before scheduling a new boundary for a changed queue.
        return () => {
            window.clearTimeout(timer);
            window.removeEventListener('focus', syncTime);
            document.removeEventListener('visibilitychange', syncTime);
        };
    }, [requests, now, setNow]);
}

// Convert a failed status update into a message the tutor can act on.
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

// Display one student's request. The parent supplies the current time, busy state and update handler.
function RequestCard({ request, now, busy, operation, onUpdate }) {
    const { unreadByRequest } = useActivity();
    const unreadMessages = unreadByRequest[request._id] ?? 0;
    const { start, verified } = getSchedule(request);
    const canReject = request.status === 'Pending';
    const canComplete = request.status === 'Accepted';
    const blocker = unavailableReason(request, now);
    const warning = canReject || canComplete ? blocker : !verified && blocker;
    const warningId = `schedule-${request._id}`;

    // Match a proposed status to a button and show progress only for the running action.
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
        <article className="ui-card booking-card request-card">
            <BookingDetails listing={request.listing} status={request.status} person={request.student}
                role="Student" startsAt={Number.isFinite(start) ? request.scheduledAt : null}
                endsAt={verified ? request.scheduledEndAt : null} contact />
            {request.price > 0 && (
                <p className="payment-note">
                    <PriceTag price={request.price} /> The student pays online after you accept. Paid sessions can be marked
                    Completed only after payment.
                </p>
            )}

            <div className="request-message">
                <h3>Student message</h3>
                <p>{request.message || 'No message'}</p>
            </div>

            {warning && <p id={warningId} className="ui-alert request-warning">{warning}</p>}

            <div className="ui-actions">
                {/* Offer decisions for pending requests and completion for accepted ones. The API enforces these rules again. */}
                {canReject && actionButton('Accepted', Boolean(blocker))}
                {canReject && actionButton('Rejected')}
                {canComplete && actionButton('Completed', Boolean(blocker))}
                <Link to={`/chat/${request._id}`} className="ui-button ui-button--secondary"
                    state={{ participantName: request.student?.name, listingTitle: request.listing?.title, from: '/incoming-requests' }}>
                    Message Student
                    {unreadMessages > 0 && <span className="chat-unread-dot" aria-label={`${unreadMessages} unread`}>{unreadMessages}</span>}
                </Link>
            </div>
        </article>
    );
}

// Load the tutor's queue, filter it by status and coordinate decisions with the server.
function IncomingRequests() {
    // Keep the entire queue, the selected status and a clock for time-sensitive controls.
    const [requests, setRequests] = useState([]);
    const [filter, setFilter] = useState('All');
    const [now, setNow] = useState(Date.now);
    const [loading, setLoading] = useState(true);
    // Track the action in progress and whether another read is needed before accepting a new decision.
    const [operation, setOperation] = useState(null);
    const [needsRefresh, setNeedsRefresh] = useState(true);
    // Keep a failed decision separate from a failed refresh after a successful decision.
    const [error, setError] = useState('');
    const [refreshError, setRefreshError] = useState('');
    const [message, setMessage] = useState('');

    // Keep a reference to the current request so a delayed response cannot take over a newer operation.
    const activeOperation = useRef(null);
    const token = localStorage.getItem('token');

    useScheduleClock(requests, now, setNow);

    // Read the tutor's incoming bookings and ignore requests cancelled by a later navigation.
    const loadRequests = useCallback(async (controller, afterUpdate = false) => {
        setRefreshError('');

        let problem = 'Could not reload incoming requests. Use Refresh Requests to try again.';

        try {
            const response = await fetch(`${requestsUrl}/incoming`, {
                headers: { Authorization: `Bearer ${token}` },
                signal: controller.signal,
                cache: 'no-store'
            });

            // Treat an expired login differently from a valid user who lacks permission to see the requests.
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
            // Ignore a delayed response if a newer operation has taken over the page.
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

    // Reuse the same refresh callback for the initial read and the tutor's manual refresh.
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

    // Start loading when the page opens and cancel outstanding work when it closes.
    useEffect(() => {
        refresh();

        // Abort the current request so a response cannot update a page the tutor has left.
        return () => {
            const controller = activeOperation.current;
            activeOperation.current = null;
            controller?.abort();
        };
    }, [refresh]);

    // Send the requested change with the slot, status and version shown when the tutor clicked.
    async function updateStatus(request, status) {
        if (activeOperation.current || needsRefresh) return;

        const clickedAt = readClock();

        // Check the clock again at click time because the lesson might have started after the last render.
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
            // Include the tutor's original view in the PATCH so the server can detect a concurrent reschedule.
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

            // A response may have no JSON body. Check the HTTP result before treating the update as confirmed.
            const data = await response.json().catch(() => null);

            if (activeOperation.current !== controller) return;

            // Confirm the returned status before telling the tutor the action succeeded.
            if (response.ok && data?.request?.status === status) {
                setMessage(data.message || 'The request status was updated.');
                await loadRequests(controller, true);
            } else if ([400, 401, 403, 404, 409].includes(response.status)) {
                setError(responseError(response.status, data?.message));

                // A conflict can mean the student just changed the booking. Reload before another decision.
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
            // A network failure leaves the outcome unknown. Read the server's current view instead of sending the change twice.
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

    // Reload the queue after an unclear response because the database change might already have committed.
    async function reconcileUncertainUpdate(controller, explanation) {
        setError(explanation);

        const refreshed = await loadRequests(controller, true);

        if (refreshed && activeOperation.current === controller) {
            setError(`${explanation} The dashboard was refreshed. Review the current status before taking another action.`);
        }
    }

    const busy = Boolean(operation);
    // Apply the selected status locally so switching filters does not make another API call.
    const filteredRequests = requests.filter(
        request => filter === 'All' || request.status === filter
    );

    // Count the full queue by status so changing the filter leaves the summary totals intact.
    const counts = statuses.slice(1).map(status => ({
        label: status,
        status,
        count: requests.filter(request => request.status === status).length,
    }));

    return (
        <div className="booking-page incoming-requests">
            <PageHeader title="Incoming Requests"
                description="Review requests from students and manage the status of your tutoring sessions." />

            {(error || refreshError || message) && (
                <div className="booking-feedback">
                    {error && <Alert tone="error">{error}</Alert>}
                    {refreshError && <Alert tone="error">{refreshError}</Alert>}
                    {message && <Alert tone="success">{message}</Alert>}
                </div>
            )}

            {!loading && (!needsRefresh || requests.length > 0) && (
                <BookingSummary label="Incoming request counts" counts={counts} />
            )}

            <div className="ui-panel request-toolbar">
                <FormField label="Filter by status">
                    <select id="status-filter" value={filter} onChange={event => setFilter(event.target.value)}>
                        {statuses.map(status => <option key={status}>{status}</option>)}
                    </select>
                </FormField>
                <button type="button" className="ui-button ui-button--outline" disabled={busy} onClick={refresh}>
                    {operation?.type === 'refresh' && !loading ? 'Refreshing…' : 'Refresh Requests'}
                </button>
            </div>

            {loading && <PageState kind="loading" title="Loading incoming requests…" />}
            {/* A failed refresh can leave old cards visible. Warn the tutor before another decision. */}
            {!loading && needsRefresh && requests.length > 0 && (
                <Alert tone="warning">Refresh requests to verify their current status before taking another action.</Alert>
            )}
            {!loading && !needsRefresh && filteredRequests.length === 0 && (
                <PageState title={requests.length ? 'No requests match this status' : 'No incoming requests yet'} />
            )}

            <div className="booking-grid">
                {/* Pass the shared clock and action handler to each card so all buttons follow the same rules. */}
                {filteredRequests.map(request => (
                    <RequestCard key={request._id} request={request} now={now}
                        busy={busy || needsRefresh} operation={operation} onUpdate={updateStatus} />
                ))}
            </div>
        </div>
    );
}

export default IncomingRequests;
