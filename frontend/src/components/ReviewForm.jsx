import { useId, useState } from 'react';
import FormField from './ui/FormField';
import '../pages/Reviews.css';

const labels = ['Poor', 'Fair', 'Okay', 'Good', 'Excellent'];

// Start with the supplied stars and comment for editing, or defaults for a new review.
export default function ReviewForm({
    initialRating = 5, initialComment = '', buttonText, pending = false, onSubmit, onCancel,
}) {
    const id = useId();
    // Keep the selected stars and typed comment in React until the parent accepts the form.
    const [rating, setRating] = useState(initialRating);
    const [comment, setComment] = useState(initialComment);
    const [formError, setFormError] = useState('');

    // Validate the draft before handing it to the parent, which decides whether to create or update.
    function handleSubmit(event) {
        event.preventDefault();
        if (pending) return;
        // Same rules as the server: whole number 1-5, and a comment that is not just spaces
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
            setFormError('Please choose a rating from 1 to 5 stars.');
            return;
        }
        if (!comment.trim()) {
            setFormError('Please write a comment.');
            return;
        }
        setFormError('');
        onSubmit(rating, comment.trim());
    }

    return (
        <form className="review-form" onSubmit={handleSubmit}>
            <fieldset className="review-rating" disabled={pending}>
                <legend>Rating</legend>
                <div className="review-stars">
                    {/* Generate the star choices from one set of radio inputs so only one rating can be selected. */}
                    {labels.map((label, index) => {
                        const value = index + 1;
                        return (
                            <label className="review-star" key={label} data-filled={value <= rating}>
                                <input className="visually-hidden" type="radio" name={id} value={value}
                                    checked={rating === value} onChange={() => setRating(value)}
                                    aria-label={`${value} out of 5, ${label}`} required />
                                <span aria-hidden="true">{value <= rating ? '★' : '☆'}</span>
                            </label>
                        );
                    })}
                </div>
                <p className="review-rating-text">{rating} out of 5 · {labels[rating - 1]}</p>
            </fieldset>
            <FormField label="Review comment" help="Share what worked well or what could improve.">
                <textarea value={comment} onChange={event => setComment(event.target.value)}
                    rows="5" maxLength={1000} required disabled={pending} />
            </FormField>
            {formError && <p className="review-form-error" role="alert">{formError}</p>}
            <div className="ui-actions">
                <button type="submit" className="ui-button" disabled={pending}>{pending ? 'Saving review…' : buttonText}</button>
                {onCancel && <button type="button" className="ui-button ui-button--outline" disabled={pending} onClick={onCancel}>Cancel</button>}
            </div>
        </form>
    );
}
