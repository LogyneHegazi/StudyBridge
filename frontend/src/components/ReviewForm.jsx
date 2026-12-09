import { useId, useState } from 'react';
import FormField from './ui/FormField';
import '../pages/Reviews.css';

const labels = ['Poor', 'Fair', 'Okay', 'Good', 'Excellent'];

export default function ReviewForm({
    initialRating = 5, initialComment = '', buttonText, pending = false, onSubmit, onCancel,
}) {
    const id = useId();
    const [rating, setRating] = useState(initialRating);
    const [comment, setComment] = useState(initialComment);

    function handleSubmit(event) {
        event.preventDefault();
        if (!pending) onSubmit(Number(rating), comment);
    }

    return (
        <form className="review-form" onSubmit={handleSubmit}>
            <fieldset className="review-rating" disabled={pending}>
                <legend>Rating</legend>
                <div className="review-stars">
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
                    rows="5" required disabled={pending} />
            </FormField>
            <div className="ui-actions">
                <button type="submit" className="ui-button" disabled={pending}>{pending ? 'Saving review…' : buttonText}</button>
                {onCancel && <button type="button" className="ui-button ui-button--outline" disabled={pending} onClick={onCancel}>Cancel</button>}
            </div>
        </form>
    );
}
