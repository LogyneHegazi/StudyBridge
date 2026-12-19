import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import ReviewForm from '../components/ReviewForm';
import Alert from '../components/ui/Alert';
import PageHeader from '../components/ui/PageHeader';
import PageState from '../components/ui/PageState';
import Rating from '../components/ui/Rating';
import { authHeader } from '../services/auth';
import './Reviews.css';

const API = 'http://localhost:3000/api/reviews';
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

// Load the student's own reviews and let one card switch into edit mode.
export default function MyReviews() {
    const { state } = useLocation();
    // Store the saved reviews, which one is being edited and whether a write is in progress.
    const [reviews, setReviews] = useState([]);
    const [loaded, setLoaded] = useState(false);
    const [editingId, setEditingId] = useState(null);
    const [operation, setOperation] = useState(null);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState(state?.reviewSubmitted ? 'Your review was submitted.' : '');
    const pending = useRef(false);

    // Retrieve the saved reviews again so the page reflects edits and deletions.
    const loadReviews = useCallback(async signal => {
        try {
            const response = await fetch(`${API}/mine`, { headers: authHeader(), signal });
            const data = await response.json();
            if (!response.ok || !Array.isArray(data.reviews)) throw new Error(data.message || 'Could not load reviews.');
            if (!signal?.aborted) {
                setReviews(data.reviews);
                setLoaded(true);
            }
        } catch (error) {
            if (!signal?.aborted) setError(error.message || 'Could not reach the server.');
        }
    }, []);

    // Cancel the initial review request when leaving this page.
    useEffect(() => {
        const controller = new AbortController();
        const initial = window.setTimeout(() => loadReviews(controller.signal), 0);
        // Abort work for this page so a late response does not replace a newer list.
        return () => {
            window.clearTimeout(initial);
            controller.abort();
        };
    }, [loadReviews]);

    // Share request and feedback logic between editing a review and deleting it.
    async function changeReview(id, method, body) {
        if (pending.current) return;
        // Ask for confirmation before issuing a permanent delete.
        if (method === 'DELETE' && !window.confirm('Delete this review?')) return;
        pending.current = true;
        setOperation(method);
        setError('');
        setSuccess('');
        try {
            // PUT sends changed fields while DELETE only needs the review ID.
            const response = await fetch(`${API}/${id}`, {
                method,
                headers: { ...authHeader(), ...(body && { 'Content-Type': 'application/json' }) },
                ...(body && { body: JSON.stringify(body) }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Could not update the review.');
            if (method === 'PUT') setEditingId(null);
            setSuccess(method === 'PUT' ? 'Your review was updated.' : 'Your review was deleted.');
            // Reload after the write so the saved text or removal is visible without refreshing the browser.
            await loadReviews();
        } catch (error) {
            setError(error.message || 'Could not reach the server.');
        } finally {
            pending.current = false;
            setOperation(null);
        }
    }

    return (
        <div className="reviews-page">
            <PageHeader title="My Reviews" description="View and manage the feedback you’ve shared with your tutors."
                actions={<Link className="ui-button ui-button--outline" to="/my-sessions">My Sessions</Link>} />
            {success && <Alert tone="success">{success}</Alert>}
            {loaded && error && <Alert tone="error">{error}</Alert>}
            {!loaded && (error
                ? <PageState kind="error" title="Reviews unavailable" description={error} />
                : <PageState kind="loading" title="Loading your reviews…" />)}
            {loaded && (
                <>
                    <p className="reviews-count">{reviews.length} {reviews.length === 1 ? 'review' : 'reviews'}</p>
                    {reviews.length === 0 && <PageState title="You haven’t written any reviews yet" />}
                    <div className="review-grid">
                        {/* Use the database ID to keep the editing controls attached to the correct review. */}
                        {reviews.map(review => {
                            const date = Date.parse(review.createdAt);
                            return (
                                <article className="ui-card review-card" key={review._id}>
                                    <header>
                                        <h2>{review.tutor?.name || 'Tutor unavailable'}</h2>
                                        {Number.isFinite(date) && <time dateTime={review.createdAt}>{dateFormat.format(date)}</time>}
                                    </header>
                                    {/* Swap the saved review for a form initialized with its current values. */}
                                    {editingId === review._id ? (
                                        <ReviewForm initialRating={review.rating} initialComment={review.comment}
                                            buttonText="Save Changes" pending={operation === 'PUT'}
                                            onSubmit={(rating, comment) => changeReview(review._id, 'PUT', { rating, comment })}
                                            onCancel={() => setEditingId(null)} />
                                    ) : (
                                        <>
                                            <Rating value={review.rating} />
                                            <p className="review-comment">{review.comment}</p>
                                            <div className="ui-actions">
                                                <button type="button" className="ui-button ui-button--secondary" disabled={Boolean(operation)}
                                                    onClick={() => { setEditingId(review._id); setError(''); setSuccess(''); }}>Edit</button>
                                                <button type="button" className="ui-button ui-button--destructive" disabled={Boolean(operation)}
                                                    onClick={() => changeReview(review._id, 'DELETE')}>Delete</button>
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
