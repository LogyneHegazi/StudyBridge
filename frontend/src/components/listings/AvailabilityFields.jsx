import FormField from '../ui/FormField';
import Icon from '../ui/Icon';

// Render a pair of time inputs for each slot. The parent owns the array and handles all changes.
export default function AvailabilityFields({ slots, onChange, onAdd, onRemove }) {
    return (
        <fieldset className="listing-fields">
            <legend>Availability</legend>
            <p>Choose when students can request a session.</p>
            {/* Pass the row index back with each edit so typing in one slot leaves its neighbors alone. */}
            {slots.map((slot, index) => (
                <fieldset key={slot._id ?? index} className="listing-slot">
                    <legend>Time slot {index + 1}</legend>
                    <div className="listing-field-pair">
                        <FormField label="Start date and time">
                            <input type="datetime-local" name="startsAt" value={slot.startsAt}
                                onChange={event => onChange(index, event)} required />
                        </FormField>
                        <FormField label="End date and time">
                            <input type="datetime-local" name="endsAt" value={slot.endsAt}
                                onChange={event => onChange(index, event)} required />
                        </FormField>
                    </div>
                    {slots.length > 1 && (
                        <button type="button" className="ui-button ui-button--outline"
                            aria-label={`Remove slot ${index + 1}`} onClick={() => onRemove(index)}>
                            Remove slot
                        </button>
                    )}
                </fieldset>
            ))}
            <div>
                <button type="button" className="ui-button ui-button--secondary" onClick={onAdd}>
                    <Icon name="add" /> Add time slot
                </button>
            </div>
        </fieldset>
    );
}
