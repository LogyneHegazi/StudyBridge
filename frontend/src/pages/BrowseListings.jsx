import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { requestMySessions, sendBookingMutation } from '../services/bookingMutation';
import PriceTag from '../components/payments/PriceTag';
import RatingSummary from '../components/payments/RatingSummary';
import { formatPrice } from '../services/paymentService';

import { ListingMode, TutorAvatar } from '../components/listings/ListingMeta';
import Alert from '../components/ui/Alert';
import FormField from '../components/ui/FormField';
import Icon from '../components/ui/Icon';
import PageHeader from '../components/ui/PageHeader';
import PageState from '../components/ui/PageState';
import './Listings.css';

// Let a student narrow the catalog and request a time without losing selections on other cards.
function BrowseListings() {
  // Keep the API results intact so sorting and filtering can be undone locally.
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Key each choice, message and submission result by listing ID so cards can be edited independently.
  const [selectedSlots, setSelectedSlots] = useState({});
  const [messages, setMessages] = useState({});
  const [feedback, setFeedback] = useState({});
  const [submitting, setSubmitting] = useState({});
  // Remember uncertain attempts separately from confirmed slots so the user can check before retrying.
  const [unconfirmed, setUnconfirmed] = useState({});
  const [confirmedSlots, setConfirmedSlots] = useState({});
  // Search, subject and sort controls change the visible cards while ratings arrive separately.
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('All');
  const [ratings, setRatings] = useState({});
  const [sortBy, setSortBy] = useState('soonest');


  // Load the catalog on mount. Changes made by another tutor do not automatically rerun this effect.
  useEffect(() => {
    // Load the active catalog and then request ratings for the tutors represented in the results.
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

        // Average rating of every tutor on the page (public, no login needed)
        // Request ratings once per distinct tutor even when one tutor offers several listings.
        const tutorIds = [...new Set((data.listings || []).map(listing => listing.tutor?._id).filter(Boolean))];
        if (tutorIds.length) {
          fetch(`http://localhost:3000/api/reviews/summaries?tutorIds=${tutorIds.join(',')}`)
            .then(res => (res.ok ? res.json() : { summaries: {} }))
            .then(result => setRatings(result.summaries || {}))
            .catch(() => {});
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchListings();
  }, []);

  // Check the selected slot and submit this listing's optional note and slot ID to the booking API.
  const handleRequest = async (listingId) => {
    const slotId = selectedSlots[listingId];
    if (submitting[listingId] || unconfirmed[listingId] || confirmedSlots[slotId]) return;

    // Attach a missing-time error to this card so feedback on other listings stays intact.
    if (!slotId) {
      setFeedback((prev) => ({
        ...prev,
        [listingId]: { tone: 'error', text: 'Please select a time slot.' }
      }));
      return;
    }

    try {
      // Disable just this listing's request action until the API call finishes.
      setSubmitting((prev) => ({
        ...prev,
        [listingId]: true
      }));

      // A failed connection can hide a successful booking. Check saved sessions before allowing a repeat.
      const result = await sendBookingMutation('', 'POST', { listingId, slotId, message: messages[listingId] || '' });
      if (result.uncertain) {
        setUnconfirmed(previous => ({ ...previous, [listingId]: slotId }));
        await checkRequest(listingId, slotId);
        return;
      }

      // Confirm the submitted request before resetting this card's inputs.
      setFeedback((prev) => ({
        ...prev,
        [listingId]: { tone: 'success', text: 'Your tutoring request was submitted successfully!' }
      }));

      // Clear the time and draft message while retaining choices made on other cards.
      setSelectedSlots((prev) => ({
        ...prev,
        [listingId]: ''
      }));

      setMessages((prev) => ({
        ...prev,
        [listingId]: ''
      }));

    } catch (err) {
      // Show the server's rejection beside the listing that caused it.
      setFeedback((prev) => ({
        ...prev,
        [listingId]: { tone: 'error', text: err.message }
      }));
    } finally {
      // Release the busy flag on success, rejection or a network error.
      setSubmitting((prev) => ({
        ...prev,
        [listingId]: false
      }));
    }
  };

  // Look for the selected slot in My Sessions when a lost response leaves the first request uncertain.
  async function checkRequest(listingId, slotId) {
    setSubmitting(previous => ({ ...previous, [listingId]: true }));
    // Tell the student why the page is reading bookings after an attempted submission.
    setFeedback(previous => ({
      ...previous,
      [listingId]: { tone: 'info', text: 'Checking My Sessions for this request…' }
    }));
    try {
      // Look for the same listing and slot in the student's saved requests.
      const { sessions } = await requestMySessions();
      const found = sessions.some(session =>
        session.listing?._id === listingId && session.slotId === slotId &&
        ['Pending', 'Accepted', 'Completed'].includes(session.status)
      );
      if (found) setConfirmedSlots(previous => ({ ...previous, [slotId]: true }));
      setSelectedSlots(previous => ({ ...previous, [listingId]: '' }));
      setUnconfirmed(previous => ({ ...previous, [listingId]: null }));
      setFeedback(previous => ({ ...previous, [listingId]: { tone: found ? 'success' : 'warning', text: found
        ? 'A request for this slot is already in My Sessions.'
        : 'The request could not be confirmed. My Sessions was refreshed. Review it before trying again.' } }));
    } catch {
      // Keep the retry option available when even the follow-up read fails.
      setFeedback(previous => ({
        ...previous,
        [listingId]: { tone: 'warning', text: 'The request could not be confirmed and My Sessions could not be refreshed. Check again before submitting another request for this listing.' }
      }));
    } finally {
      setSubmitting(previous => ({ ...previous, [listingId]: false }));
    }
  }

  // Build the subject menu from the returned listings, then combine the search and subject tests.
  const subjects = [...new Set(listings.map(listing => listing.subject).filter(Boolean))];
  const query = searchTerm.trim().toLowerCase();
  // Combine an exact subject match with a case-insensitive search across three visible fields.
  const filteredListings = listings.filter(listing => (
    (!query || [listing.subject, listing.title, listing.tutor?.name].some(text => text?.toLowerCase().includes(query))) &&
    (selectedSubject === 'All' || listing.subject === selectedSubject)
  ));

  // Earliest upcoming slot of a listing, or Infinity when it has none
  // Use the earliest future start for sorting. Infinity places listings with no remaining time last.
  const nextSlot = listing => Math.min(
    ...(listing.availableSlots ?? []).map(slot => new Date(slot.startsAt).getTime()).filter(time => time > Date.now()),
    Infinity
  );
  const sorters = {
    // Compare the next available times so the nearest lesson appears first.
    soonest: (a, b) => nextSlot(a) - nextSlot(b),
    // Put lower session prices first, treating a missing price as free.
    priceLow: (a, b) => (a.price ?? 0) - (b.price ?? 0),
    // Reverse the price comparison to put the most expensive lesson first.
    priceHigh: (a, b) => (b.price ?? 0) - (a.price ?? 0),
    // Rank tutors by average stars and treat missing summaries as zero.
    rating: (a, b) => (ratings[b.tutor?._id]?.average ?? 0) - (ratings[a.tutor?._id]?.average ?? 0),
  };
  const sortedListings = [...filteredListings].sort(sorters[sortBy]);

  // Restore the full catalog and default ordering without fetching the listings again.
  function resetFilters() {
    setSearchTerm('');
    setSelectedSubject('All');
    setSortBy('soonest');
  }

  return (
    <div className="listing-page">
      <PageHeader title="Browse Tutoring Listings" description="Find a peer tutor by subject and request an available time." />
      {loading && <PageState kind="loading" title="Loading tutoring listings…" />}
      {error && <PageState kind="error" title="Could not load tutoring listings" description={error} />}
      {!loading && !error && (
        <>
          <div className="ui-panel listing-filters" role="search" aria-label="Find tutoring listings">
            <div className="listing-search">
              <FormField label="Search by subject, title or tutor">
                <input type="search" placeholder="e.g. Mathematics or a tutor name" value={searchTerm}
                  onChange={event => setSearchTerm(event.target.value)} />
              </FormField>
              <Icon name="search" />
            </div>
            <FormField label="Subject filter">
              <select value={selectedSubject} onChange={event => setSelectedSubject(event.target.value)}>
                <option value="All">All subjects</option>
                {subjects.map(subject => <option key={subject}>{subject}</option>)}
              </select>
            </FormField>
            <FormField label="Sort by">
              <select value={sortBy} onChange={event => setSortBy(event.target.value)}>
                <option value="soonest">Soonest available</option>
                <option value="priceLow">Price: low to high</option>
                <option value="priceHigh">Price: high to low</option>
                <option value="rating">Highest rated</option>
              </select>
            </FormField>
            <button type="button" className="ui-button ui-button--outline" onClick={resetFilters}
              disabled={!searchTerm && selectedSubject === 'All' && sortBy === 'soonest'}>
              Reset filters
            </button>
          </div>

          <p className="listing-result-count" role="status">
            {filteredListings.length} {filteredListings.length === 1 ? 'listing' : 'listings'} found
          </p>
          {/* Distinguish an empty catalog from a search that happens to match no cards. */}
          {listings.length === 0 && <PageState title="No tutoring listings available yet" />}
          {listings.length > 0 && filteredListings.length === 0 && (
            <PageState title="No listings match your search" description="Try a different subject or reset your filters." />
          )}

          <div className="market-grid">
            {/* Use the listing ID to keep the selected time, draft message and feedback local to this card. */}
            {sortedListings.map(listing => {
              const id = listing._id;
              const tutorName = listing.tutor?.name || 'Unknown tutor';
              const slots = listing.availableSlots?.filter(slot => new Date(slot.startsAt) > new Date()) ?? [];
              const busy = submitting[id] || Boolean(unconfirmed[id]);
              const notice = feedback[id];

              return (
                <article className="ui-card market-card" key={id}>
                  <header>
                    <div className="listing-meta">
                      <span className="listing-subject">{listing.subject}</span>
                      <ListingMode mode={listing.mode} />
                      <PriceTag price={listing.price} />
                    </div>
                    <h2>{listing.title}</h2>
                    <div className="listing-tutor">
                      <TutorAvatar name={listing.tutor?.name} />
                      {listing.tutor?._id ? <Link to={`/tutors/${listing.tutor._id}`}>{tutorName}</Link> : <span>{tutorName}</span>}
                      <RatingSummary summary={ratings[listing.tutor?._id]} />
                    </div>
                  </header>
                  <p className="listing-description">{listing.description}</p>

                  <div className="listing-booking">
                    {/* Offer only remaining times, or explain why this listing cannot currently be booked. */}
                    {slots.length > 0 ? (
                      <FormField label="Available time slot">
                        <select value={selectedSlots[id] || ''} disabled={busy}
                          onChange={event => setSelectedSlots(previous => ({ ...previous, [id]: event.target.value }))}>
                          <option value="">Choose a time slot</option>
                          {/* Use the stored slot ID as the selection value while displaying local times. */}
                          {slots.map(slot => (
                            <option key={slot._id} value={slot._id} disabled={confirmedSlots[slot._id]}>
                              {new Date(slot.startsAt).toLocaleString()} – {new Date(slot.endsAt).toLocaleTimeString()}
                            </option>
                          ))}
                        </select>
                      </FormField>
                    ) : <p>No available time slots.</p>}
                    <FormField label="Message to tutor (optional)">
                      <textarea rows="2" value={messages[id] || ''}
                        onChange={event => setMessages(previous => ({ ...previous, [id]: event.target.value }))} />
                    </FormField>
                    {listing.price > 0 && (
                      <p className="payment-note">
                        Price: {formatPrice(listing.price)} per session. You pay online after the tutor accepts. Nothing is charged now.
                      </p>
                    )}
                    <button type="button" className="ui-button" onClick={() => handleRequest(id)} disabled={!slots.length || busy}>
                      {submitting[id] ? 'Submitting…' : 'Request Session'}
                    </button>
                    {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
                    {/* Let the student verify an uncertain request before submitting the same slot again. */}
                    {unconfirmed[id] && (
                      <div className="ui-actions">
                        <button type="button" className="ui-button ui-button--outline" disabled={submitting[id]}
                          onClick={() => checkRequest(id, unconfirmed[id])}>
                          Check My Sessions
                        </button>
                        <Link to="/my-sessions">My Sessions</Link>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

export default BrowseListings;
