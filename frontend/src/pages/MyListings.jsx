import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
    getMyListings,
    updateListing,
    deactivateListing,
    reactivateListing,
    deleteListing,
} from '../services/listingService';
import AvailabilityFields from '../components/listings/AvailabilityFields';
import ListingFields from '../components/listings/ListingFields';
import { ListingMode } from '../components/listings/ListingMeta';
import Alert from '../components/ui/Alert';
import Icon from '../components/ui/Icon';
import PageHeader from '../components/ui/PageHeader';
import PageState from '../components/ui/PageState';
import StatusBadge from '../components/ui/StatusBadge';
import PriceTag from '../components/payments/PriceTag';
import './Listings.css';

// Convert a stored timestamp into the local format expected by a date and time input.
function formatDateTime(date) {
    const value = new Date(date);
    const offset = value.getTimezoneOffset();
    return new Date(value.getTime() - offset * 60000).toISOString().slice(0, 16);
}

// Show all listings owned by the tutor and manage a separate editing draft.
export default function MyListings() {
    // Keep the last saved cards while loading or editing. A separate draft lets Cancel discard changes.
    const [listings, setListings] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState(null);
    const [editForm, setEditForm] = useState(null);

    // Fetch the owner's full list on mount, including inactive listings the catalog hides.
    useEffect(() => {
        getMyListings()
            .then(data => setListings(data.listings))
            .catch(error => setError(error.message))
            .finally(() => setLoading(false));
    }, []);

    // Copy a listing into form values while retaining slot IDs that existing bookings depend on.
    function handleEdit(listing) {
        setNotice(null);
        setEditForm({
            ...listing,
            // Copy each slot before formatting its dates so its existing ID survives the edit.
            availableSlots: listing.availableSlots.map(slot => ({
                ...slot,
                startsAt: formatDateTime(slot.startsAt),
                endsAt: formatDateTime(slot.endsAt),
            })),
        });
    }

    // Update the selected field on the draft without changing the displayed saved listing.
    function changeField(event) {
        const { name, value } = event.target;
        setEditForm(previous => ({ ...previous, [name]: value }));
    }

    // Change the requested time field while preserving the slot's database identity.
    function changeSlot(index, event) {
        const { name, value } = event.target;
        // Build the new slot array from the latest draft so unrelated input stays unchanged.
        setEditForm(previous => ({
            ...previous,
            availableSlots: previous.availableSlots.map((slot, position) =>
                position === index ? { ...slot, [name]: value } : slot),
        }));
    }

    // Append a blank time range so the tutor can offer another lesson.
    function addSlot() {
        setEditForm(previous => ({
            ...previous,
            availableSlots: [...previous.availableSlots, { startsAt: '', endsAt: '' }],
        }));
    }

    // Remove only the selected row and leave the other time ranges in the form.
    function removeSlot(index) {
        setEditForm(previous => ({
            ...previous,
            availableSlots: previous.availableSlots.filter((_, position) => position !== index),
        }));
    }

    // Discard the draft and return to the last saved listing.
    function cancelEdit() {
        setEditForm(null);
        setNotice(null);
    }

    // Substitute the server's saved version for the matching card using its ID.
    function replaceListing(id, nextListing) {
        setListings(previous => previous.map(listing => listing._id === id ? nextListing : listing));
    }

    // Submit the edit and keep the form available if the server refuses a change to a booked slot.
    async function saveChanges(event) {
        event.preventDefault();
        const { _id, title, subject, description, mode, price, availableSlots } = editForm;

        if (!title.trim() || !subject.trim() || !description.trim()) {
            setNotice({ tone: 'error', text: 'Please complete all required fields.' });
            return;
        }
        if (!availableSlots.length) {
            setNotice({ tone: 'error', text: 'At least one time slot is required.' });
            return;
        }
        if (availableSlots.some(slot => !slot.startsAt || !slot.endsAt || new Date(slot.endsAt) <= new Date(slot.startsAt))) {
            setNotice({ tone: 'error', text: 'Please check your available time slots.' });
            return;
        }

        try {
            const data = await updateListing(_id, {
                title,
                subject,
                description,
                mode,
                price: price ?? 0,
                // Send each slot's _id so existing bookings keep pointing at it.
                availableSlots: availableSlots.map(({ _id, startsAt, endsAt }) => ({ ...(_id && { _id }), startsAt, endsAt })),
            });
            replaceListing(_id, data.listing);
            setEditForm(previous => previous?._id === _id ? null : previous);
            setNotice({ tone: 'success', text: 'Listing updated successfully!' });
        } catch (error) {
            setNotice({ tone: 'error', text: error.message });
        }
    }

    // Choose deactivate or reactivate from the saved flag and use the returned listing to redraw the card.
    async function changeStatus(listing) {
        try {
            const data = listing.isActive
                ? await deactivateListing(listing._id)
                : await reactivateListing(listing._id);
            replaceListing(listing._id, data.listing);
            setNotice({
                tone: 'success',
                text: listing.isActive ? 'Listing deactivated successfully!' : 'Listing reactivated successfully!',
            });
        } catch (error) {
            setNotice({ tone: 'error', text: error.message });
        }
    }

    // Ask for confirmation before deletion and remove the card only after the server accepts it.
    async function removeListing(id) {
        if (!window.confirm('Are you sure you want to delete this listing?')) return;
        try {
            await deleteListing(id);
            setListings(previous => previous.filter(listing => listing._id !== id));
            setNotice({ tone: 'success', text: 'Tutoring listing deleted successfully!' });
        } catch (error) {
            setNotice({ tone: 'error', text: error.message });
        }
    }

    const activeCount = listings.filter(listing => listing.isActive).length;

    return (
        <div className="listing-page listing-management">
            <PageHeader title="My Tutoring Listings" description="Manage your tutoring offers and availability."
                actions={<Link className="ui-button" to="/create-listing"><Icon name="add" />Create Listing</Link>} />
            {notice && !editForm && <Alert tone={notice.tone}>{notice.text}</Alert>}
            {loading && <PageState kind="loading" title="Loading your listings…" />}
            {error && <PageState kind="error" title="Could not load your listings" description={error} />}
            {!loading && !error && (
                <>
                    <div className="ui-panel listing-summary" aria-label="Listing counts">
                        <p><strong>{listings.length}</strong> total</p>
                        <p><strong>{activeCount}</strong> active</p>
                        <p><strong>{listings.length - activeCount}</strong> inactive</p>
                    </div>
                    {!listings.length && <PageState title="You haven’t created any listings yet"
                        description="Create a listing to share a subject and set your availability." />}
                    <div className="market-grid">
                        {/* Compare each saved ID with the draft to decide which card needs the edit form. */}
                        {listings.map(listing => {
                            const editing = editForm?._id === listing._id;
                            const slots = listing.availableSlots;
                            return (
                                <article className={`ui-card market-card managed-listing${editing ? ' managed-listing--editing' : ''}`}
                                    key={listing._id}>
                                    {editing ? (
                                        <>
                                            <h2>Edit Listing</h2>
                                            <form className="listing-form" onSubmit={saveChanges}>
                                                <ListingFields values={editForm} onChange={changeField} />
                                                <AvailabilityFields slots={editForm.availableSlots} onChange={changeSlot}
                                                    onAdd={addSlot} onRemove={removeSlot} />
                                                {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
                                                <div className="ui-actions">
                                                    <button type="submit" className="ui-button">Save Changes</button>
                                                    <button type="button" className="ui-button ui-button--outline" onClick={cancelEdit}>
                                                        Cancel Editing
                                                    </button>
                                                </div>
                                            </form>
                                        </>
                                    ) : (
                                        <>
                                            <header>
                                                <div className="listing-meta">
                                                    <StatusBadge status={listing.isActive ? 'Active' : 'Inactive'} />
                                                    <span className="listing-subject">{listing.subject}</span>
                                                    <ListingMode mode={listing.mode} />
                                                    <PriceTag price={listing.price} />
                                                </div>
                                                <h2>{listing.title}</h2>
                                            </header>
                                            <p className="listing-description">{listing.description}</p>
                                            <section className="listing-slots">
                                                <h3>Availability</h3>
                                                {/* Show the saved schedule separately from the editable time inputs. */}
                                                {slots.length ? (
                                                    <ul>
                                                        {/* Show each saved range with a stable ID when one is available. */}
                                                        {slots.map((slot, index) => (
                                                            <li key={slot._id ?? index}>
                                                                <Icon name="calendar" />
                                                                <span>{new Date(slot.startsAt).toLocaleString()} – {new Date(slot.endsAt).toLocaleString()}</span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                ) : <p>No time slots added.</p>}
                                            </section>
                                            <div className="ui-actions">
                                                <button type="button" className="ui-button ui-button--secondary" onClick={() => handleEdit(listing)}>
                                                    Edit Listing
                                                </button>
                                                <button type="button" className="ui-button ui-button--outline" onClick={() => changeStatus(listing)}>
                                                    {listing.isActive ? 'Deactivate' : 'Reactivate'}
                                                </button>
                                                <button type="button" className="ui-button ui-button--destructive" onClick={() => removeListing(listing._id)}>
                                                    Delete
                                                </button>
                                            </div>
                                        </>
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
