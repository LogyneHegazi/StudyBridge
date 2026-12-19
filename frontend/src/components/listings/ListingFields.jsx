import FormField from '../ui/FormField';

// Use the parent form's values and change handler for both new and existing listings.
export default function ListingFields({ values, onChange }) {
    return (
        <fieldset className="listing-fields">
            <legend>Listing details</legend>
            <div className="listing-field-pair">
                <FormField label="Listing title">
                    <input name="title" value={values.title} onChange={onChange} required />
                </FormField>
                <FormField label="Subject">
                    <input name="subject" value={values.subject} onChange={onChange} required />
                </FormField>
            </div>
            <FormField label="Description" help="Tell students what you can help them learn.">
                <textarea name="description" rows="4" value={values.description} onChange={onChange} required />
            </FormField>
            <FormField label="Tutoring mode">
                <select name="mode" value={values.mode} onChange={onChange}>
                    <option value="Online">Online</option>
                    <option value="OnCampus">On Campus</option>
                </select>
            </FormField>
            <FormField label="Price per session (EGP)" help="Leave 0 for a free session. Paid sessions: 30 to 10,000 EGP.">
                <input name="price" type="number" min="0" max="10000" step="0.01" inputMode="decimal"
                    value={values.price ?? 0} onChange={onChange} />
            </FormField>
        </fieldset>
    );
}
