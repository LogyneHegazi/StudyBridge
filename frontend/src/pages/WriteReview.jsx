import { useRef, useState } from 'react';
import { Link, useLocation, useParams, useNavigate } from 'react-router-dom';
import ReviewForm from '../components/ReviewForm';
import Alert from '../components/ui/Alert';
import PageHeader from '../components/ui/PageHeader';
import { authHeader } from '../services/auth';
import './Reviews.css';

// Connect the shared review form to the completed session identified in the URL.
export default function WriteReview() {
    // The tutor is worked out by the server from the booking, so only the session id is sent
    const { sessionId } = useParams();
    const { state } = useLocation();
    // Keep submission errors beside the form and disable repeat clicks while waiting.
    const [error, setError] = useState('');
    const [pending, setPending] = useState(false);
    const submitting = useRef(false);
    const navigate = useNavigate();

    // Send the stars, comment and session ID. The backend determines the tutor and author.
    async function handleSubmit(rating, comment) {
        if (submitting.current) return;
        submitting.current = true;
        setPending(true);
        setError('');
        try {
            // The booking ID links this feedback to a completed session. The server checks authorship.
            const response = await fetch('http://localhost:3000/api/reviews', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...authHeader() },
                body: JSON.stringify({ sessionRequest: sessionId, rating, comment: comment.trim() }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Could not submit your review.');
            navigate('/my-reviews', { state: { reviewSubmitted: true } });
        } catch (error) {
            setError(error.message || 'Could not reach the server.');
        } finally {
            submitting.current = false;
            setPending(false);
        }
    }

    return (
        <div className="reviews-page reviews-page--form">
            <PageHeader title="Review your tutor" description="Tell your tutor how the session went."
                actions={<Link className="ui-button ui-button--outline" to="/my-sessions">Back to My Sessions</Link>} />
            <div className="ui-card review-card">
                {(state?.listingTitle || state?.participantName) && (
                    <div className="review-context">
                        {state.listingTitle && <h2>{state.listingTitle}</h2>}
                        {state.participantName && <p>Tutor: {state.participantName}</p>}
                    </div>
                )}
                {error && <Alert tone="error">{error}</Alert>}
                <ReviewForm buttonText="Submit Review" pending={pending} onSubmit={handleSubmit} />
            </div>
        </div>
    );
}
