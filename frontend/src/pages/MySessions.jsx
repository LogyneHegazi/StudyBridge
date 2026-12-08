
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { requestMySessions, sendBookingMutation } from '../services/bookingMutation';
import './MySessions.css';

function MySessions() {
  const [sessions, setSessions] = useState([]);
  const [bookedSlotsByListing, setBookedSlotsByListing] = useState({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [reschedulingId, setReschedulingId] = useState(null);
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);

  const refreshSessions = async () => {
    try {
      const data = await requestMySessions();
      setSessions(data.sessions || []);
      setBookedSlotsByListing(data.bookedSlotsByListing || {});
      setNowMs(Date.now());
      setNeedsRefresh(false);
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;

    const loadInitialSessions = async () => {
      try {
        const data = await requestMySessions();
        if (!cancelled) {
          setSessions(data.sessions || []);
          setBookedSlotsByListing(data.bookedSlotsByListing || {});
          setNowMs(Date.now());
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

    loadInitialSessions();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleOpenReschedule = (session) => {
    setFeedback('');
    setError('');
    setReschedulingId(session._id);
    setSelectedSlotId('');
  };

  const handleConfirmReschedule = async (sessionId) => {
    if (actionLoading || needsRefresh) return;
    if (!selectedSlotId) {
      setError('Please select a new time slot before confirming.');
      return;
    }

    try {
      setActionLoading(true);
      setError('');
      setFeedback('');

      const result = await sendBookingMutation(`/${sessionId}/reschedule`, 'PATCH', { slotId: selectedSlotId });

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
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancelSession = async (sessionId) => {
    if (actionLoading || needsRefresh) return;
    if (!window.confirm('Are you sure you want to cancel this tutoring session?')) {
      return;
    }

    try {
      setActionLoading(true);
      setError('');
      setFeedback('');

      const result = await sendBookingMutation(`/${sessionId}/cancel`, 'PATCH');

      if (reschedulingId === sessionId) {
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

          const otherSlots = availableSlots.filter(
            (slot) =>
              String(slot._id) !== String(session.slotId) &&
              new Date(slot.startsAt).getTime() > nowMs &&
              !bookedSlotIds.has(String(slot._id))
          );

          return (
            <div className="session-card" key={session._id}>
              <h2>{session.listing?.title || 'Tutoring session'}</h2>
              <p>Subject: {session.listing?.subject || 'N/A'}</p>
              <p>Tutor: {session.listing?.tutor?.name || 'Unknown'}</p>
              <p>Date: {new Date(session.scheduledAt).toLocaleString()}</p>

              <p>
                Status:{' '}
                <span
                  className={`request-status ${(session.status || '').toLowerCase()}`}
                >
                  {session.status}
                </span>
              </p>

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
                            onClick={() => handleConfirmReschedule(session._id)}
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
                        onClick={() => handleCancelSession(session._id)}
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

