import FormField from '../ui/FormField';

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
        </fieldset>
    );
}
