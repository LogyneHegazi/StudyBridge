
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { requestMySessions, sendBookingMutation } from '../services/bookingMutation';

function BrowseListings() {
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedSlots, setSelectedSlots] = useState({});
  const [messages, setMessages] = useState({});
  const [feedback, setFeedback] = useState({});
  const [submitting, setSubmitting] = useState({});
  const [unconfirmed, setUnconfirmed] = useState({});
  const [confirmedSlots, setConfirmedSlots] = useState({});
  const [searchTerm, setSearchTerm] = useState('');
const [selectedSubject, setSelectedSubject] = useState('All');


  useEffect(() => {
    const fetchListings = async () => {
      try {
        const token = localStorage.getItem('token');

        const response = await fetch(
          'http://localhost:3000/api/session-requests/listings',
          {
            headers: {
              Authorization: `Bearer ${token}`
            }
          }
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || 'Failed to load listings');
        }

        setListings(data.listings || []);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchListings();
  }, []);

  const handleRequest = async (listingId) => {
    const slotId = selectedSlots[listingId];
    if (submitting[listingId] || unconfirmed[listingId] || confirmedSlots[slotId]) return;

    if (!slotId) {
      setFeedback((prev) => ({
        ...prev,
        [listingId]: 'Please select a time slot.'
      }));
      return;
    }

    try {
      setSubmitting((prev) => ({
        ...prev,
        [listingId]: true
      }));

      const result = await sendBookingMutation('', 'POST', { listingId, slotId, message: messages[listingId] || '' });
      if (result.uncertain) {
        setUnconfirmed(previous => ({ ...previous, [listingId]: slotId }));
        await checkRequest(listingId, slotId);
        return;
      }

      setFeedback((prev) => ({
        ...prev,
        [listingId]: 'Your tutoring request was submitted successfully!'
      }));

      setSelectedSlots((prev) => ({
        ...prev,
        [listingId]: ''
      }));

      setMessages((prev) => ({
        ...prev,
        [listingId]: ''
      }));

    } catch (err) {
      setFeedback((prev) => ({
        ...prev,
        [listingId]: err.message
      }));
    } finally {
      setSubmitting((prev) => ({
        ...prev,
        [listingId]: false
      }));
    }
  };

  async function checkRequest(listingId, slotId) {
    setSubmitting(previous => ({ ...previous, [listingId]: true }));
    setFeedback(previous => ({ ...previous, [listingId]: 'Checking My Sessions for this request…' }));
    try {
      const { sessions } = await requestMySessions();
      const found = sessions.some(session =>
        session.listing?._id === listingId && session.slotId === slotId &&
        ['Pending', 'Accepted', 'Completed'].includes(session.status)
      );
      if (found) setConfirmedSlots(previous => ({ ...previous, [slotId]: true }));
      setSelectedSlots(previous => ({ ...previous, [listingId]: '' }));
      setUnconfirmed(previous => ({ ...previous, [listingId]: null }));
      setFeedback(previous => ({ ...previous, [listingId]: found
        ? 'A request for this slot is already in My Sessions.'
        : 'The request could not be confirmed. My Sessions was refreshed. Review it before trying again.' }));
    } catch {
      setFeedback(previous => ({
        ...previous,
        [listingId]: 'The request could not be confirmed and My Sessions could not be refreshed. Check again before submitting another request for this listing.'
      }));
    } finally {
      setSubmitting(previous => ({ ...previous, [listingId]: false }));
    }
  }

  if (loading) return <p>Loading tutoring listings...</p>;
  if (error) return <p>{error}</p>;
  const subjects = [
  ...new Set(
    listings
      .map((listing) => listing.subject)
      .filter(Boolean)
  )
];

const filteredListings = listings.filter((listing) => {
  const matchesSearch = listing.subject
    ?.toLowerCase()
    .includes(searchTerm.toLowerCase());

  const matchesSubject =
    selectedSubject === 'All' ||
    listing.subject === selectedSubject;

  return matchesSearch && matchesSubject;
});


  return (
    <div>
      <h1>Browse Tutoring Listings</h1>
      <div>
  <input
    type="text"
    placeholder="Search by subject..."
    value={searchTerm}
    onChange={(e) => setSearchTerm(e.target.value)}
  />

  <select
    value={selectedSubject}
    onChange={(e) => setSelectedSubject(e.target.value)}
  >
    <option value="All">All Subjects</option>

    {subjects.map((subject) => (
      <option key={subject} value={subject}>
        {subject}
      </option>
    ))}
  </select>
</div>

{filteredListings.length === 0 ? (
  <p>
    {listings.length === 0
      ? 'No tutoring listings available yet.'
      : 'No listings match your search.'}
  </p>
) : (
  filteredListings.map((listing) => (
        listings.map((listing) => (
          <div key={listing._id}>
            <h2>{listing.title}</h2>

            <p>Subject: {listing.subject}</p>
            <p>{listing.description}</p>
            <p>
              Tutor:{' '}
              {listing.tutor?._id ? (
                <Link to={`/tutors/${listing.tutor._id}`}>{listing.tutor.name}</Link>
              ) : (
                'Unknown'
              )}
            </p>
            <p>Mode: {listing.mode}</p>

            <h3>Available Time Slots</h3>

            {listing.availableSlots?.filter(
              (slot) => new Date(slot.startsAt) > new Date()
            ).length > 0 ? (
              <select
                value={selectedSlots[listing._id] || ''}
                disabled={submitting[listing._id] || Boolean(unconfirmed[listing._id])}
                onChange={(e) =>
                  setSelectedSlots((prev) => ({
                    ...prev,
                    [listing._id]: e.target.value
                  }))
                }
              >
                <option value="">Choose a time slot</option>

                {listing.availableSlots
                  .filter((slot) => new Date(slot.startsAt) > new Date())
                  .map((slot) => (
                    <option key={slot._id} value={slot._id} disabled={confirmedSlots[slot._id]}>
                      {new Date(slot.startsAt).toLocaleString()}
                      {' - '}
                      {new Date(slot.endsAt).toLocaleTimeString()}
                    </option>
                  ))}
              </select>
            ) : (
              <p>No available time slots.</p>
            )}

            <h3>Message to Tutor (Optional)</h3>

            <textarea
              placeholder="Write a message to your tutor..."
              value={messages[listing._id] || ''}
              onChange={(e) =>
                setMessages((prev) => ({
                  ...prev,
                  [listing._id]: e.target.value
                }))
              }
            />

            <br />

            <button
              onClick={() => handleRequest(listing._id)}
              disabled={
                !listing.availableSlots?.some(
                  (slot) => new Date(slot.startsAt) > new Date()
                ) ||
                submitting[listing._id] || Boolean(unconfirmed[listing._id])
              }
            >
              {submitting[listing._id]
                ? 'Submitting...'
                : 'Request Session'}
            </button>

            {feedback[listing._id] && (
              <p>{feedback[listing._id]}</p>
            )}

            {unconfirmed[listing._id] && (
              <>
                <button type="button" disabled={submitting[listing._id]}
                  onClick={() => checkRequest(listing._id, unconfirmed[listing._id])}>
                  Check My Sessions
                </button>
                {' '}
                <Link to="/my-sessions">My Sessions</Link>
              </>
            )}

            <hr />
          </div>
        ))
           )))}
    </div>
  );
}

export default BrowseListings;

