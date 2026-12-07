import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import './MySessions.css';

async function requestMySessions() {
  const token = localStorage.getItem('token');
  const response = await fetch(
    'http://localhost:3000/api/session-requests/my-sessions',
    {
      headers: { Authorization: `Bearer ${token}` }
    }
  );

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || 'Failed to load your sessions');
  }

  return data;
}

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

  const refreshSessions = async () => {
    try {
      const data = await requestMySessions();
      setSessions(data.sessions || []);
      setBookedSlotsByListing(data.bookedSlotsByListing || {});
      setNowMs(Date.now());
    } catch (err) {
      setError(err.message);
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
    if (!selectedSlotId) {
      setError('Please select a new time slot before confirming.');
      return;
    }

    try {
      setActionLoading(true);
      setError('');
      setFeedback('');

      const token = localStorage.getItem('token');
      const response = await fetch(
        `http://localhost:3000/api/session-requests/${sessionId}/reschedule`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ slotId: selectedSlotId })
        }
      );

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || 'Failed to reschedule session');
      }

      setReschedulingId(null);
      setSelectedSlotId('');
      setFeedback(data.message || 'Session rescheduled successfully!');
      await refreshSessions();
    } catch (err) {
      setError(err.message);
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancelSession = async (sessionId) => {
    if (!window.confirm('Are you sure you want to cancel this tutoring session?')) {
      return;
    }

    try {
      setActionLoading(true);
      setError('');
      setFeedback('');

      const token = localStorage.getItem('token');
      const response = await fetch(
        `http://localhost:3000/api/session-requests/${sessionId}/cancel`,
        {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${token}` }
        }
      );

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || 'Failed to cancel session');
      }

      if (reschedulingId === sessionId) {
        setReschedulingId(null);
        setSelectedSlotId('');
      }

      setFeedback(data.message || 'Session cancelled.');
      await refreshSessions();
    } catch (err) {
      setError(err.message);
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) return <p>Loading your sessions...</p>;

  return (
    <div className="my-sessions">
      <h1>My Tutoring Sessions</h1>

      {feedback && <p className="session-success">{feedback}</p>}
      {error && <p className="session-error">{error}</p>}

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
                            disabled={actionLoading}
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
                        disabled={actionLoading || !isListingActive}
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
                        disabled={actionLoading}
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
