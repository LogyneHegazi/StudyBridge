import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { authHeader, handleExpiredLogin } from '../services/auth';
import { requestMySessions, sendBookingMutation } from '../services/bookingMutation';
import './MySessions.css';

const CALENDAR_API = 'http://localhost:3000/api/calendar';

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

function MySessions() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [sessions, setSessions] = useState([]);
  const [bookedSlotsByListing, setBookedSlotsByListing] = useState({});
  const [tutorBusyIntervals, setTutorBusyIntervals] = useState({});
  const [calendarStatus, setCalendarStatus] = useState({
    configured: false,
    connected: false,
    email: ''
  });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(() => {
    const param = searchParams.get('calendar');
    if (param === 'denied') return 'Google Calendar authorization was cancelled.';
    if (param === 'error') return 'Could not complete Google Calendar authorization.';
    return '';
  });
  const [feedback, setFeedback] = useState(() =>
    searchParams.get('calendar') === 'connected'
      ? 'Google Calendar connected and upcoming accepted sessions synchronized.'
      : ''
  );

  const [reschedulingId, setReschedulingId] = useState(null);
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);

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

  useEffect(() => {
    let cancelled = false;

    const loadInitialData = async () => {
      try {
        const [data, calStatus] = await Promise.all([
          requestMySessions(),
          fetchCalendarStatus().catch(() => ({
            configured: false,
            connected: false,
            email: ''
          }))
        ]);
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

  const handleOpenReschedule = (session) => {
    setFeedback('');
    setError('');
    setReschedulingId(session._id);
    setSelectedSlotId('');
  };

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

      const result = await sendBookingMutation(`/${session._id}/reschedule`, 'PATCH', {
        slotId: selectedSlotId,
        expectedSlotId: session.slotId,
        expectedStatus: session.status,
        expectedVersion: session.version ?? session.__v ?? 0
      });

      setReschedulingId(null);
      setSelectedSlotId('');
      if (result.uncertain) {
        await reconcileUncertainBooking();
      } else {
        setFeedback(result.data.message || 'Session rescheduled successfully!');
        await refreshConfirmedBooking();
      }
    } catch (err) {
      setError(err.message);
      await refreshSessions({ preserveError: true });
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancelSession = async (session) => {
    if (actionLoading || needsRefresh) return;
    if (!window.confirm('Are you sure you want to cancel this tutoring session?')) {
      return;
    }

    try {
      setActionLoading(true);
      setError('');
      setFeedback('');

      const result = await sendBookingMutation(`/${session._id}/cancel`, 'PATCH', {
        expectedSlotId: session.slotId,
        expectedStatus: session.status,
        expectedVersion: session.version ?? session.__v ?? 0
      });

      if (reschedulingId === session._id) {
        setReschedulingId(null);
        setSelectedSlotId('');
      }

      if (result.uncertain) {
        await reconcileUncertainBooking();
      } else {
        setFeedback(result.data.message || 'Session cancelled.');
        await refreshConfirmedBooking();
      }
    } catch (err) {
      setError(err.message);
      await refreshSessions({ preserveError: true });
    } finally {
      setActionLoading(false);
    }
  };

  const handleConnectGoogleCalendar = async () => {
    try {
      setActionLoading(true);
      setError('');
      setFeedback('');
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

  const handleDisconnectGoogleCalendar = async () => {
    try {
      setActionLoading(true);
      setError('');
      setFeedback('');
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

  const handleSyncSession = async (sessionId) => {
    try {
      setActionLoading(true);
      setError('');
      setFeedback('');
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
      setActionLoading(false);
    }
  };

  async function refreshConfirmedBooking() {
    setNeedsRefresh(true);
    const refreshed = await refreshSessions();
    setError(refreshed
      ? ''
      : 'The booking update succeeded, but My Sessions could not be refreshed. Refresh My Sessions before making another booking change.');
  }

  async function reconcileUncertainBooking() {
    setNeedsRefresh(true);
    const refreshed = await refreshSessions();
    setError(refreshed
      ? 'The booking update could not be confirmed. My Sessions was refreshed. Review the current booking before trying again.'
      : 'The booking update could not be confirmed. Refresh My Sessions successfully before trying another booking action.');
  }

  async function retrySessionRefresh() {
    setActionLoading(true);
    try {
      if (feedback) await refreshConfirmedBooking();
      else await reconcileUncertainBooking();
    } finally {
      setActionLoading(false);
    }
  }

  if (loading) return <p>Loading your sessions...</p>;

  return (
    <div className="my-sessions">
      <h1>My Tutoring Sessions</h1>

      <div className="calendar-banner">
        <div>
          <strong>Google Calendar Sync:</strong>{' '}
          {!calendarStatus.configured ? (
            <span className="session-note">
              Not configured on server (add Google OAuth credentials to enable).
            </span>
          ) : calendarStatus.connected ? (
            <span>
              Connected{calendarStatus.email ? ` (${calendarStatus.email})` : ''}
            </span>
          ) : (
            <span>Not connected</span>
          )}
        </div>
        {calendarStatus.configured && (
          <div>
            {calendarStatus.connected ? (
              <button
                type="button"
                className="close-button"
                disabled={actionLoading}
                onClick={handleDisconnectGoogleCalendar}
              >
                Disconnect Calendar
              </button>
            ) : (
              <button
                type="button"
                className="reschedule-button"
                disabled={actionLoading}
                onClick={handleConnectGoogleCalendar}
              >
                Connect Google Calendar
              </button>
            )}
          </div>
        )}
      </div>

      {feedback && <p className="session-success">{feedback}</p>}
      {error && <p className="session-error">{error}</p>}

      {needsRefresh && (
        <button type="button" disabled={actionLoading} onClick={retrySessionRefresh}>
          Refresh My Sessions
        </button>
      )}

      {sessions.length === 0 ? (
        <p>You haven't requested any tutoring sessions yet.</p>
      ) : (
        sessions.map((session) => {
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

          const otherSlots = availableSlots.filter((slot) => {
            if (String(slot._id) === String(session.slotId)) return false;
            const slotStartMs = new Date(slot.startsAt).getTime();
            const slotEndMs = new Date(slot.endsAt).getTime();
            if (slotStartMs <= nowMs) return false;
            if (bookedSlotIds.has(String(slot._id))) return false;
            const overlapsTutorBooking = busyIntervals.some(
              (interval) =>
                String(interval.requestId) !== String(session._id) &&
                slotStartMs < new Date(interval.endsAt).getTime() &&
                slotEndMs > new Date(interval.startsAt).getTime()
            );
            return !overlapsTutorBooking;
          });

          return (
            <div className="session-card" key={session._id}>
              <h2>{session.listing?.title || 'Tutoring session'}</h2>
              <p>Subject: {session.listing?.subject || 'N/A'}</p>
              <p>Tutor: {session.listing?.tutor?.name || 'Unknown'}</p>
              <p>
                Date: {new Date(session.scheduledAt).toLocaleString()}
                {session.scheduledEndAt
                  ? ` - ${new Date(session.scheduledEndAt).toLocaleTimeString()}`
                  : ''}
              </p>

              <p>
                Status:{' '}
                <span
                  className={`request-status ${(session.status || '').toLowerCase()}`}
                >
                  {session.status}
                </span>
              </p>

              {calendarStatus.connected && (
                <div className="calendar-session-status">
                  {session.calendarSync?.studentEventId ? (
                    <span className="session-note">
                      Synced to Google Calendar ({session.calendarSync.syncedStatus || session.status})
                    </span>
                  ) : session.status === 'Accepted' ? (
                    <span className="session-note">Not yet synced to Google Calendar.</span>
                  ) : null}
                  {session.calendarSync?.lastError && (
                    <span className="session-error">
                      {' '}
                      Calendar error: {session.calendarSync.lastError}
                    </span>
                  )}
                  {session.status === 'Accepted' && isUpcoming && (
                    <button
                      type="button"
                      className="sync-button"
                      disabled={actionLoading}
                      onClick={() => handleSyncSession(session._id)}
                    >
                      {session.calendarSync?.studentEventId ? 'Re-sync Calendar' : 'Sync to Calendar'}
                    </button>
                  )}
                </div>
              )}

              {/* Open the conversation for this tutoring request */}
              <div style={{ marginTop: '12px' }}>
                <Link
                  to={`/chat/${session._id}`}
                  className="message-button"
                >
                  Message Tutor
                </Link>
              </div>

              {isEligibleStatus && !isUpcoming && (
                <p className="session-note">
                  This session time has already passed and can no longer be modified.
                </p>
              )}

              {canModify && (
                <div className="session-actions">
                  {reschedulingId === session._id && isListingActive ? (
                    <>
                      {otherSlots.length === 0 ? (
                        <p className="session-note">
                          No available future time slots for this listing.
                        </p>
                      ) : (
                        <>
                          <label htmlFor={`slot-select-${session._id}`}>
                            Choose a new time slot:
                          </label>

                          <select
                            id={`slot-select-${session._id}`}
                            value={selectedSlotId}
                            onChange={(e) => setSelectedSlotId(e.target.value)}
                          >
                            <option value="">-- Select a time slot --</option>

                            {otherSlots.map((slot) => (
                              <option key={slot._id} value={slot._id}>
                                {new Date(slot.startsAt).toLocaleString()} -{' '}
                                {new Date(slot.endsAt).toLocaleTimeString()}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            className="confirm-button"
                            disabled={actionLoading || needsRefresh}
                            onClick={() => handleConfirmReschedule(session)}
                          >
                            Confirm Reschedule
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        className="close-button"
                        disabled={actionLoading}
                        onClick={() => setReschedulingId(null)}
                      >
                        Close
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="reschedule-button"
                        disabled={actionLoading || needsRefresh || !isListingActive}
                        title={
                          !isListingActive
                            ? 'This listing is inactive and cannot be rescheduled.'
                            : undefined
                        }
                        onClick={() => handleOpenReschedule(session)}
                      >
                        Reschedule
                      </button>

                      <button
                        type="button"
                        className="cancel-button"
                        disabled={actionLoading || needsRefresh}
                        onClick={() => handleCancelSession(session)}
                      >
                        Cancel Session
                      </button>

                      {!isListingActive && (
                        <span className="session-note">
                          Listing is inactive — rescheduling is disabled.
                        </span>
                      )}
                    </>
                  )}
                </div>
              )}

              {session.status === 'Completed' && tutorId && (
                <div style={{ marginTop: '12px' }}>
                  <Link to={`/review/${session._id}/${tutorId}`}>
                    Write Review
                  </Link>
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}

export default MySessions;
