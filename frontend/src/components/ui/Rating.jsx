// Draw a five-star scale from the supplied rating value.
export default function Rating({ value }) {
    return (
        <span className="ui-rating">
            <span className="ui-rating-stars" aria-hidden="true">
                {Array.from({ length: 5 }, (_, index) => index < value ? '★' : '☆').join('')}
            </span>
            <span>{value} out of 5</span>
        </span>
    );
}
