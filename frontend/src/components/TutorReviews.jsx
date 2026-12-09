import { useEffect, useState } from 'react';
import PageState from './ui/PageState';
import Rating from './ui/Rating';
import '../pages/TutorProfile.css';

export default function TutorReviews({ tutorId }) {
    const [result, setResult] = useState(null);

    useEffect(() => {
        const controller = new AbortController();

        fetch(`http://localhost:3000/api/reviews/tutor/${tutorId}`, { signal: controller.signal })
            .then(async response => {
                if (!response.ok) throw new Error('Could not load reviews for this tutor.');
                const data = await response.json();
                if (!Array.isArray(data.reviews)) throw new Error('Could not load reviews for this tutor.');
                if (!controller.signal.aborted) setResult({ tutorId, reviews: data.reviews, summary: data.summary });
            })
            .catch(() => {
                if (!controller.signal.aborted) setResult({ tutorId, error: true });
            });

        return () => controller.abort();
    }, [tutorId]);

    const current = result?.tutorId === tutorId ? result : null;
    const reviews = current?.reviews ?? [];
    // The server works out the average; fall back to counting here if it is missing
    const count = current?.summary?.count ?? reviews.length;
    const average = current?.summary?.average != null
        ? current.summary.average.toFixed(1)
        : reviews.length
            ? (reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length).toFixed(1)
            : null;

    return (
        <section className="tutor-reviews">
            <h2>Reviews</h2>
            {!current && <PageState kind="loading" title="Loading reviews…" />}
            {current?.error && (
                <PageState kind="error" title="Reviews unavailable" description="Could not load reviews for this tutor." />
            )}
            {current && !current.error && !reviews.length && <PageState title="No reviews yet" />}
            {average && (
                <>
                    <p className="tutor-review-summary">
                        <span className="tutor-rating" aria-hidden="true">★</span>
                        <strong>{average} out of 5</strong>
                        <span>from {count} {count === 1 ? 'review' : 'reviews'}</span>
                    </p>
                    <ul className="tutor-review-list">
                        {reviews.map(review => (
                            <li className="ui-card" key={review._id}>
                                <div className="tutor-review-author">
                                    <strong>{review.student?.name || 'Student'}</strong>
                                    <Rating value={review.rating} />
                                </div>
                                <p>{review.comment}</p>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </section>
    );
}
