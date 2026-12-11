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
  const [ratings, setRatings] = useState({});
  const [sortBy, setSortBy] = useState('soonest');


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

        // Average rating of every tutor on the page (public, no login needed)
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

  const handleRequest = async (listingId) => {
    const slotId = selectedSlots[listingId];
    if (submitting[listingId] || unconfirmed[listingId] || confirmedSlots[slotId]) return;

    if (!slotId) {
      setFeedback((prev) => ({
        ...prev,
        [listingId]: { tone: 'error', text: 'Please select a time slot.' }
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
        [listingId]: { tone: 'success', text: 'Your tutoring request was submitted successfully!' }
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
        [listingId]: { tone: 'error', text: err.message }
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
    setFeedback(previous => ({
      ...previous,
      [listingId]: { tone: 'info', text: 'Checking My Sessions for this request…' }
    }));
    try {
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
      setFeedback(previous => ({
        ...previous,
        [listingId]: { tone: 'warning', text: 'The request could not be confirmed and My Sessions could not be refreshed. Check again before submitting another request for this listing.' }
      }));
    } finally {
      setSubmitting(previous => ({ ...previous, [listingId]: false }));
    }
  }

  const subjects = [...new Set(listings.map(listing => listing.subject).filter(Boolean))];
  const query = searchTerm.trim().toLowerCase();
  const filteredListings = listings.filter(listing => (
    (!query || [listing.subject, listing.title, listing.tutor?.name].some(text => text?.toLowerCase().includes(query))) &&
    (selectedSubject === 'All' || listing.subject === selectedSubject)
  ));

  // Earliest upcoming slot of a listing, or Infinity when it has none
  const nextSlot = listing => Math.min(
    ...(listing.availableSlots ?? []).map(slot => new Date(slot.startsAt).getTime()).filter(time => time > Date.now()),
    Infinity
  );
  const sorters = {
    soonest: (a, b) => nextSlot(a) - nextSlot(b),
    priceLow: (a, b) => (a.price ?? 0) - (b.price ?? 0),
    priceHigh: (a, b) => (b.price ?? 0) - (a.price ?? 0),
    rating: (a, b) => (ratings[b.tutor?._id]?.average ?? 0) - (ratings[a.tutor?._id]?.average ?? 0),
  };
  const sortedListings = [...filteredListings].sort(sorters[sortBy]);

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
          {listings.length === 0 && <PageState title="No tutoring listings available yet" />}
          {listings.length > 0 && filteredListings.length === 0 && (
            <PageState title="No listings match your search" description="Try a different subject or reset your filters." />
          )}

          <div className="market-grid">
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
                    {slots.length > 0 ? (
                      <FormField label="Available time slot">
                        <select value={selectedSlots[id] || ''} disabled={busy}
                          onChange={event => setSelectedSlots(previous => ({ ...previous, [id]: event.target.value }))}>
                          <option value="">Choose a time slot</option>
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
