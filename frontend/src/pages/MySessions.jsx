import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { authHeader, handleExpiredLogin } from '../services/auth';
import { requestMySessions, sendBookingMutation } from '../services/bookingMutation';
import BookingDetails from '../components/booking/BookingDetails';
import Icon from '../components/ui/Icon';
import { useActivity } from '../components/activityContext';
import BookingSummary from '../components/booking/BookingSummary';
import Alert from '../components/ui/Alert';
import FormField from '../components/ui/FormField';
import PageHeader from '../components/ui/PageHeader';
import PageState from '../components/ui/PageState';
import PaymentBox from '../components/payments/PaymentBox';
import { confirmPayment, getMyPayments, getPaymentConfig, startCheckout, REFUND_WINDOW_HOURS } from '../services/paymentService';
import './Booking.css';
import './MySessions.css';

const calendarCallbackFeedback = 'Google Calendar connected and upcoming accepted sessions synchronized.';
const CALENDAR_API = 'http://localhost:3000/api/calendar';
const slotDateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

// Show the start and end together so students can compare replacement times.
function formatBookingSlot(start, end) {
  // Format both endpoints of the proposed time range using the reader's locale.
  return [start, end].map(value => {
    const date = value ? new Date(value) : null;
    return date && Number.isFinite(date.getTime()) ? slotDateTime.format(date) : 'Unavailable';
  }).join(' – ');
}

// Ask whether Google is available and connected before showing calendar actions.
async function fetchCalendarStatus() {
  const response = await fetch(`${CALENDAR_API}/status`, {
    headers: authHeader(),
    cache: 'no-store'
  });
  if (handleExpiredLogin(response)) {
    throw new Error('Your session has expired. Please log in again.');
  }
  if (!response.ok) {
    return { configured: false, connected: false, email: '' };
  }
  return response.json();
}

// Hours from now until a date (used for the refund rule when cancelling)
// Convert the remaining time to hours for the student cancellation policy.
function hoursUntil(value) {
  return (new Date(value).getTime() - Date.now()) / 3600000;
}

// Combine booking data with optional calendar and payment information for the signed-in student.
function MySessions() {
  const { unreadByRequest } = useActivity();
  // Read the query string because Stripe and Google return the browser here with a result code.
  const [searchParams, setSearchParams] = useSearchParams();
  // Use the booking list for cards and separate lookups for occupied slots and tutor-wide conflicts.
  const [sessions, setSessions] = useState([]);
  const [bookedSlotsByListing, setBookedSlotsByListing] = useState({});
  const [tutorBusyIntervals, setTutorBusyIntervals] = useState({});
  // Start disconnected until the server confirms that calendar access is available.
  const [calendarStatus, setCalendarStatus] = useState({
    configured: false,
    connected: false,
    email: ''
  });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  // Read the calendar return code once to explain a denied or failed connection.
  const [error, setError] = useState(() => {
    const param = searchParams.get('calendar');
    if (param === 'denied') return 'Google Calendar authorization was cancelled.';
    if (param === 'error') return 'Could not complete Google Calendar authorization.';
    return '';
  });
  // Turn an external redirect into page feedback without treating a checkout URL as proof of payment.
  const [feedback, setFeedback] = useState(() =>
    searchParams.get('calendar') === 'connected'
      ? calendarCallbackFeedback
      : searchParams.get('payment') === 'cancelled'
        ? 'Payment cancelled. You were not charged.'
        : ''
  );

  // Associate the replacement time with one card and block further actions while a change is unresolved.
  const [reschedulingId, setReschedulingId] = useState(null);
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [syncingSessionId, setSyncingSessionId] = useState(null);
  // Look up payment status by booking ID and track the checkout button that is waiting.
  const [paymentsBySession, setPaymentsBySession] = useState({});
  const [paymentsEnabled, setPaymentsEnabled] = useState(false);
  const [payingId, setPayingId] = useState(null);

  // Index payments by booking ID so each card can retrieve its own status.
  const refreshPayments = async () => {
    try {
      const { payments } = await getMyPayments();
      setPaymentsBySession(Object.fromEntries((payments || []).map(payment => [String(payment.sessionRequest), payment])));
    } catch {
      // Payments are extra information: the sessions list still works without them
    }
  };

  // Load payment information, and confirm the payment when Stripe sends the student back here
  // Check Stripe's return parameters separately so payment errors do not prevent the booking list from loading.
  useEffect(() => {
    const result = searchParams.get('payment');
    const checkoutSessionId = searchParams.get('checkout_session_id');
    // Remove the processed status from browser history so refreshing the page does not replay it.
    if (result) {
      setSearchParams({}, { replace: true });
    }

    // Check payment availability and verify any checkout return before refreshing the cards.
    const loadPayments = async () => {
      try {
        const config = await getPaymentConfig();
        setPaymentsEnabled(Boolean(config.enabled));
      } catch {
        setPaymentsEnabled(false);
      }

      if (result === 'success' && checkoutSessionId) {
        try {
          // Ask the backend to verify the checkout ID before showing a payment outcome.
          const data = await confirmPayment(checkoutSessionId);
          if (data.paid) setFeedback('Payment received. Your session is paid.');
          else if (data.refunded) setError('This session was cancelled before the payment arrived, so the payment was refunded.');
          else setFeedback('Your payment is still being processed. Refresh this page in a moment.');
        } catch (err) {
          setError(err.message);
        }
      }

      await refreshPayments();
    };

    loadPayments();
  }, [searchParams, setSearchParams]);

  // Request a Stripe URL for the selected booking and send the browser to checkout.
  const handlePay = async (session) => {
    if (payingId) return;
    try {
      setPayingId(session._id);
      setError('');
      setFeedback('');
      // The server decides the amount from the booking; the browser only says which session
      const { url } = await startCheckout(session._id);
      window.location.assign(url);
    } catch (err) {
      setError(err.message);
      setPayingId(null);
      await refreshPayments();
    }
  };

  // Replace the page's booking and availability data with a fresh server response.
  const refreshSessions = async ({ preserveError = false } = {}) => {
    try {
      const data = await requestMySessions();
      setSessions(data.sessions || []);
      setBookedSlotsByListing(data.bookedSlotsByListing || {});
      setTutorBusyIntervals(data.tutorBusyIntervals || {});
      setNowMs(Date.now());
      setNeedsRefresh(false);
      return true;
    } catch (err) {
      if (!preserveError) {
        setError(err.message);
      }
      return false;
    } finally {
      setLoading(false);
    }
  };

  // Load again after a calendar redirect and ignore a response that arrives after this effect ends.
  useEffect(() => {
    let cancelled = false;

    // Fetch sessions and calendar information together so the page can show the appropriate controls.
    const loadInitialData = async () => {
      try {
        // Calendar access is optional. Supply a disconnected state if only that request fails.
        const [data, calStatus] = await Promise.all([
          requestMySessions(),
          fetchCalendarStatus().catch(() => ({
            configured: false,
            connected: false,
            email: ''
          }))
        ]);
        // Update the cards and availability maps together only while this effect is still active.
        if (!cancelled) {
          setSessions(data.sessions || []);
          setBookedSlotsByListing(data.bookedSlotsByListing || {});
          setTutorBusyIntervals(data.tutorBusyIntervals || {});
          setCalendarStatus(calStatus);
          setNowMs(Date.now());
          if (searchParams.has('calendar')) {
            setSearchParams({}, { replace: true });
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    loadInitialData();

    return () => {
      cancelled = true;
    };
  }, [searchParams, setSearchParams]);

  // Open the time picker for one booking and clear any previous selection.
  const handleOpenReschedule = (session) => {
    setFeedback('');
    setError('');
    setReschedulingId(session._id);
    setSelectedSlotId('');
  };

  // Send the replacement slot with the booking revision the student actually saw.
  const handleConfirmReschedule = async (session) => {
    if (actionLoading || needsRefresh) return;
    if (!selectedSlotId) {
      setError('Please select a new time slot before confirming.');
      return;
    }

    try {
      setActionLoading(true);
      setError('');
      setFeedback('');

      // Send the chosen slot together with the old values so the server can spot a stale form.
      const result = await sendBookingMutation(`/${session._id}/reschedule`, 'PATCH', {
        slotId: selectedSlotId,
        expectedSlotId: session.slotId,
        expectedStatus: session.status,
        expectedVersion: session.version ?? session.__v ?? 0
      });

      setReschedulingId(null);
      setSelectedSlotId('');
      // An interrupted reply can hide a successful reschedule. Read the stored version before trying again.
      if (result.uncertain) {
        await reconcileUncertainBooking();
      } else {
        setFeedback(result.data.message || 'Session rescheduled successfully!');
        await refreshConfirmedBooking();
      }
    } catch (err) {
      setError(err.message);
      // Refresh the slots after a rejected change but preserve the reason the API gave the student.
      await refreshSessions({ preserveError: true });
    } finally {
      setActionLoading(false);
    }
  };

  // Confirm cancellation before asking the server to close the booking and evaluate any refund.
  const handleCancelSession = async (session) => {
    if (actionLoading || needsRefresh) return;
    const paid = paymentsBySession[session._id]?.status === 'Paid';
    const hoursLeft = hoursUntil(session.scheduledAt);
    const refundText = !paid ? ''
      : hoursLeft >= REFUND_WINDOW_HOURS
        ? '\n\nYou paid for this session. Cancelling now gives you a full refund.'
        : `\n\nYou paid for this session. It starts in less than ${REFUND_WINDOW_HOURS} hours, so the payment will NOT be refunded.`;
    // The student can still back out here before any cancellation request is sent.
    if (!window.confirm(`Are you sure you want to cancel this tutoring session?${refundText}`)) {
      return;
    }

    try {
      setActionLoading(true);
      setError('');
      setFeedback('');

      // Identify the original booking revision even though cancellation needs no new slot.
      const result = await sendBookingMutation(`/${session._id}/cancel`, 'PATCH', {
        expectedSlotId: session.slotId,
        expectedStatus: session.status,
        expectedVersion: session.version ?? session.__v ?? 0
      });

      if (reschedulingId === session._id) {
        setReschedulingId(null);
        setSelectedSlotId('');
      }

      // A confirmed cancellation can change both the schedule and payment information.
      if (result.uncertain) {
        await reconcileUncertainBooking();
      } else {
        setFeedback(result.data.message || 'Session cancelled.');
        await refreshConfirmedBooking();
        await refreshPayments();
      }
    } catch (err) {
      setError(err.message);
      await refreshSessions({ preserveError: true });
    } finally {
      setActionLoading(false);
    }
  };

  // Request a signed consent link from the backend before redirecting to Google.
  const handleConnectGoogleCalendar = async () => {
    try {
      setActionLoading(true);
      setError('');
      setFeedback('');
      // Get the Google consent address from the server so OAuth credentials stay off the page.
      const response = await fetch(`${CALENDAR_API}/google/auth-url`, {
        headers: authHeader()
      });
      if (handleExpiredLogin(response)) {
        throw new Error('Your session has expired. Please log in again.');
      }
      const data = await response.json();
      if (!response.ok || !data.url) {
        throw new Error(data.message || 'Could not start Google Calendar authorization.');
      }
      window.location.assign(data.url);
    } catch (err) {
      setError(err.message);
      setActionLoading(false);
    }
  };

  // Ask the backend to remove saved calendar access and update the connection controls.
  const handleDisconnectGoogleCalendar = async () => {
    try {
      setActionLoading(true);
      setError('');
      setFeedback('');
      // Remove the saved connection on the server before changing the local controls.
      const response = await fetch(`${CALENDAR_API}/google/disconnect`, {
        method: 'DELETE',
        headers: authHeader()
      });
      if (handleExpiredLogin(response)) {
        throw new Error('Your session has expired. Please log in again.');
      }
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || 'Could not disconnect Google Calendar.');
      }
      setCalendarStatus((prev) => ({ ...prev, connected: false, email: '' }));
      setFeedback(data.message || 'Google Calendar disconnected.');
    } catch (err) {
      setError(err.message);
    } finally {
      setActionLoading(false);
    }
  };

  // Ask the server to retry Google synchronization for one booking.
  const handleSyncSession = async (sessionId) => {
    try {
      setActionLoading(true);
      setSyncingSessionId(sessionId);
      setError('');
      setFeedback('');
      // Ask the server to synchronize this booking and then reload its saved calendar result.
      const response = await fetch(`${CALENDAR_API}/sync/${sessionId}`, {
        method: 'POST',
        headers: authHeader()
      });
      if (handleExpiredLogin(response)) {
        throw new Error('Your session has expired. Please log in again.');
      }
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || 'Calendar synchronization failed.');
      }
      setFeedback(data.message || 'Session synchronized with Google Calendar.');
      await refreshSessions({ preserveError: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setSyncingSessionId(null);
      setActionLoading(false);
    }
  };

  // The write succeeded. Refresh the cards separately so a read failure does not imply the write failed.
  async function refreshConfirmedBooking() {
    setNeedsRefresh(true);
    const refreshed = await refreshSessions();
    setError(refreshed
      ? ''
      : 'The booking update succeeded, but My Sessions could not be refreshed. Refresh My Sessions before making another booking change.');
  }

  // Read the latest booking state before allowing a repeat of an action that may have succeeded.
  async function reconcileUncertainBooking() {
    setNeedsRefresh(true);
    const refreshed = await refreshSessions();
    setError(refreshed
      ? 'The booking update could not be confirmed. My Sessions was refreshed. Review the current booking before trying again.'
      : 'The booking update could not be confirmed. Refresh My Sessions successfully before trying another booking action.');
  }

  // Choose the recovery message according to whether the earlier change was confirmed.
  async function retrySessionRefresh() {
    setActionLoading(true);
    try {
      if (feedback) await refreshConfirmedBooking();
      else await reconcileUncertainBooking();
    } finally {
      setActionLoading(false);
    }
  }

  const localValidation = reschedulingId && error === 'Please select a new time slot before confirming.';
  const callbackUnverified = feedback === calendarCallbackFeedback && !calendarStatus.connected;
  const counts = [
    { label: 'Upcoming', count: sessions.filter(session =>
      ['Pending', 'Accepted'].includes(session.status) && new Date(session.scheduledAt).getTime() > nowMs).length },
    // Count each status separately so the summary reflects the current collection of sessions.
    ...['Pending', 'Accepted', 'Completed'].map(status => ({
      label: status,
      status,
      count: sessions.filter(session => session.status === status).length,
    })),
  ];

  return (
    <div className="booking-page my-sessions">
      <PageHeader title="My Tutoring Sessions"
        description="Track your tutoring requests, manage upcoming sessions, and sync accepted bookings with Google Calendar." />

      {loading ? <PageState kind="loading" title="Loading your sessions…" /> : (
        <>
          {(sessions.length > 0 || !error) && <BookingSummary label="Tutoring session counts" counts={counts} />}

          <section className="ui-card booking-calendar" aria-labelledby="calendar-heading">
            <div className="booking-calendar-status">
              <Icon name="calendar" />
              <div>
                <h2 id="calendar-heading">Google Calendar</h2>
                {/* Distinguish a missing integration from an available calendar the user has yet to connect. */}
                {!calendarStatus.configured ? (
                  <p>Calendar integration is not configured.</p>
                ) : calendarStatus.connected ? (
                  <p>Connected{calendarStatus.email ? ` · ${calendarStatus.email}` : ''}</p>
                ) : <p>Not connected</p>}
              </div>
            </div>
            {calendarStatus.configured && (
              <button type="button"
                className={calendarStatus.connected ? 'ui-button ui-button--outline' : 'ui-button'}
                disabled={actionLoading}
                onClick={calendarStatus.connected ? handleDisconnectGoogleCalendar : handleConnectGoogleCalendar}>
                {calendarStatus.connected ? 'Disconnect Calendar' : 'Connect Google Calendar'}
              </button>
            )}
          </section>

          {(feedback || (error && !localValidation) || needsRefresh) && (
            <div className="booking-feedback">
              {feedback && (
                <Alert tone={callbackUnverified ? 'info' : 'success'}>
                  {callbackUnverified ? 'Google Calendar authorization returned. The connection status could not be confirmed.' : feedback}
                </Alert>
              )}
              {error && !localValidation && <Alert tone="error">{error}</Alert>}
              {/* Offer a fresh read if the page cannot safely tell which booking version is current. */}
              {needsRefresh && (
                <div>
                  <button type="button" className="ui-button ui-button--outline" disabled={actionLoading}
                    onClick={retrySessionRefresh}>
                    {actionLoading ? 'Refreshing My Sessions…' : 'Refresh My Sessions'}
                  </button>
                </div>
              )}
            </div>
          )}

          {sessions.length === 0 && !error && (
            <PageState title="You haven’t requested any tutoring sessions yet" />
          )}
          <div className="booking-grid">
            {/* Derive the available actions separately for each booking using its status, time and listing. */}
            {sessions.map((session) => {
              const tutorId = session.listing?.tutor?._id;
              const isEligibleStatus =
                session.status === 'Pending' || session.status === 'Accepted';
              const isUpcoming = new Date(session.scheduledAt).getTime() > nowMs;
              const canModify = isEligibleStatus && isUpcoming;
              const isListingActive =
                Boolean(session.listing) && session.listing.isActive !== false;

              const availableSlots = session.listing?.availableSlots || [];
              const listingId = session.listing?._id;
              const bookedSlotIds = new Set(
                ((listingId && bookedSlotsByListing[listingId]) || []).map(String)
              );
              const busyIntervals = (tutorId && tutorBusyIntervals[String(tutorId)]) || [];

              // Exclude occupied slots and overlapping lessons even when the tutor teaches through another listing.
              const otherSlots = availableSlots.filter((slot) => {
                if (String(slot._id) === String(session.slotId)) return false;
                const slotStartMs = new Date(slot.startsAt).getTime();
                const slotEndMs = new Date(slot.endsAt).getTime();
                if (slotStartMs <= nowMs) return false;
                if (bookedSlotIds.has(String(slot._id))) return false;
                // Ignore the current request and test the replacement against other bookings for this tutor.
                const overlapsTutorBooking = busyIntervals.some(
                  (interval) =>
                    String(interval.requestId) !== String(session._id) &&
                    slotStartMs < new Date(interval.endsAt).getTime() &&
                    slotEndMs > new Date(interval.startsAt).getTime()
                );
                return !overlapsTutorBooking;
              });

              return (
                <article className="ui-card booking-card session-card" key={session._id}>
                  <BookingDetails listing={session.listing} status={session.status} person={session.listing?.tutor}
                    role="Tutor" startsAt={session.scheduledAt} endsAt={session.scheduledEndAt} />

                  <PaymentBox session={session} payment={paymentsBySession[session._id]}
                    paymentsEnabled={paymentsEnabled} isUpcoming={isUpcoming}
                    busy={payingId === session._id} onPay={() => handlePay(session)} />

                  {/* Show calendar details only when they belong to a connected account. */}
                  {calendarStatus.connected && (session.calendarSync?.studentEventId || session.calendarSync?.lastError ||
                      session.status === 'Accepted') && (
                    <div className="booking-calendar-session">
                      {session.calendarSync?.studentEventId ? (
                        <p className="booking-note">
                          Synced to Google Calendar ({session.calendarSync.syncedStatus || session.status})
                        </p>
                      ) : session.status === 'Accepted' ? (
                        <p className="booking-note">Not yet synced to Google Calendar.</p>
                      ) : null}
                      {session.calendarSync?.lastError && (
                        <Alert tone="error">Calendar error: {session.calendarSync.lastError}</Alert>
                      )}
                      {session.status === 'Accepted' && isUpcoming && (
                        <button type="button" className="ui-button ui-button--outline" disabled={actionLoading}
                          onClick={() => handleSyncSession(session._id)}>
                        {syncingSessionId === session._id ? 'Synchronizing…' :
                          session.calendarSync?.studentEventId ? 'Re-sync Calendar' : 'Sync to Calendar'}
                        </button>
                      )}
                    </div>
                  )}

                  {isEligibleStatus && !isUpcoming && (
                    <p className="booking-note">This session time has already passed and can no longer be modified.</p>
                  )}

                  {/* Open the replacement picker only for the selected booking on an active listing. */}
                  {canModify && reschedulingId === session._id && isListingActive ? (
                    <div className="booking-reschedule">
                      <h3>Reschedule session</h3>
                      {otherSlots.length === 0 ? (
                        <p className="booking-note">No available future time slots for this listing.</p>
                      ) : (
                        <FormField label="Choose a new time slot">
                          <select id={`slot-select-${session._id}`} value={selectedSlotId}
                            disabled={actionLoading || needsRefresh}
                            onChange={event => setSelectedSlotId(event.target.value)}>
                            <option value="">Select a time slot</option>
                            {otherSlots.map(slot => (
                              <option key={slot._id} value={slot._id}>{formatBookingSlot(slot.startsAt, slot.endsAt)}</option>
                            ))}
                          </select>
                        </FormField>
                      )}
                      {localValidation && <Alert tone="error">{error}</Alert>}
                      <div className="ui-actions">
                        {otherSlots.length > 0 && (
                          <button type="button" className="ui-button" disabled={actionLoading || needsRefresh}
                            onClick={() => handleConfirmReschedule(session)}>
                            Confirm Reschedule
                          </button>
                        )}
                        <button type="button" className="ui-button ui-button--outline" disabled={actionLoading}
                          onClick={() => setReschedulingId(null)}>
                          Cancel Editing
                        </button>
                      </div>
                    </div>
                  ) : null}

                  <div className="ui-actions">
                    {/* Keep the usual controls out of the way while this booking is being rescheduled. */}
                    {canModify && !(reschedulingId === session._id && isListingActive) && (
                      <>
                        <button type="button" className="ui-button" disabled={actionLoading || needsRefresh || !isListingActive}
                          title={!isListingActive ? 'This listing is inactive and cannot be rescheduled.' : undefined}
                          onClick={() => handleOpenReschedule(session)}>
                          Reschedule
                        </button>
                        <button type="button" className="ui-button ui-button--destructive"
                          disabled={actionLoading || needsRefresh} onClick={() => handleCancelSession(session)}>
                          Cancel Session
                        </button>
                      </>
                    )}
                    <Link to={`/chat/${session._id}`} className="ui-button ui-button--secondary"
                      state={{ participantName: session.listing?.tutor?.name, listingTitle: session.listing?.title }}>
                      Message Tutor
                      {unreadByRequest[session._id] > 0 && (
                        <span className="chat-unread-dot" aria-label={`${unreadByRequest[session._id]} unread`}>{unreadByRequest[session._id]}</span>
                      )}
                    </Link>
                    {/* A completed session with a known tutor can link to the review form. */}
                    {session.status === 'Completed' && tutorId && (
                      <Link className="ui-button ui-button--outline" to={`/review/${session._id}/${tutorId}`}
                        state={{ participantName: session.listing?.tutor?.name, listingTitle: session.listing?.title }}>
                        Write Review
                      </Link>
                    )}
                  </div>
                  {canModify && !isListingActive && (
                    <p className="booking-note">
                      {session.listing ? 'Listing is inactive — rescheduling is disabled.' : 'Listing is unavailable — rescheduling is disabled.'}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

export default MySessions;
