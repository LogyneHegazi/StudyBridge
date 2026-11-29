import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

function MySessions() {
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [reschedulingId, setReschedulingId] = useState(null);
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  const fetchSessions = async () => {
    try {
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

      setSessions(data.sessions || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSessions();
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
      await fetchSessions();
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
      await fetchSessions();
    } catch (err) {
      setError(err.message);
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) return <p>Loading your sessions...</p>;

  return (
    <div>
      <h1>My Tutoring Sessions</h1>

      {feedback && <p style={{ color: 'green' }}>{feedback}</p>}
      {error && <p style={{ color: 'red' }}>{error}</p>}

      {sessions.length === 0 ? (
        <p>You haven't requested any tutoring sessions yet.</p>
      ) : (
        sessions.map((session) => {
          const tutorId = session.listing?.tutor?._id;
          const canModify =
            session.status === 'Pending' || session.status === 'Accepted';
          const availableSlots = session.listing?.availableSlots || [];
          const otherSlots = availableSlots.filter(
            (slot) => slot._id !== session.slotId
          );

          return (
            <div key={session._id}>
              <h2>{session.listing?.title || 'Tutoring session'}</h2>
              <p>Subject: {session.listing?.subject || 'N/A'}</p>
              <p>Tutor: {session.listing?.tutor?.name || 'Unknown'}</p>
              <p>Date: {new Date(session.scheduledAt).toLocaleString()}</p>
              <p>Status: <strong>{session.status}</strong></p>

              {canModify && (
                <div style={{ marginTop: '0.5rem', marginBottom: '0.5rem' }}>
                  {reschedulingId === session._id ? (
                    <div>
                      {otherSlots.length === 0 ? (
                        <p>No alternative time slots available for this listing.</p>
                      ) : (
                        <>
                          <label htmlFor={`slot-select-${session._id}`}>
                            Choose a new time slot:{' '}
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
                          </select>{' '}
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={() => handleConfirmReschedule(session._id)}
                          >
                            Confirm Reschedule
                          </button>{' '}
                        </>
                      )}
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => setReschedulingId(null)}
                      >
                        Close
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => handleOpenReschedule(session)}
                      >
                        Reschedule
                      </button>{' '}
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => handleCancelSession(session._id)}
                      >
                        Cancel Session
                      </button>
                    </>
                  )}
                </div>
              )}

              {session.status === 'Completed' && tutorId && (
                <Link to={`/review/${session._id}/${tutorId}`}>
                  Write Review
                </Link>
              )}

              <hr />
            </div>
          );
        })
      )}
    </div>
  );
}

export default MySessions;