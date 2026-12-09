import { createListing } from '../services/listingService';
import { useState } from 'react';

import AvailabilityFields from '../components/listings/AvailabilityFields';
import ListingFields from '../components/listings/ListingFields';
import Alert from '../components/ui/Alert';
import PageHeader from '../components/ui/PageHeader';
import './Listings.css';

function CreateListing() {

    // Store the listing information
    const [formData, setFormData] = useState({
        title: '',
        subject: '',
        description: '',
        mode: 'Online',
        price: 0,
        availableSlots: [
            {
                startsAt: '',
                endsAt: ''
            }
        ]
    });

    // Store success and error messages
    const [message, setMessage] = useState(null);
    const [submitting, setSubmitting] = useState(false);

    // Handle normal input changes
    const handleChange = (e) => {
        const { name, value } = e.target;

        setFormData({
            ...formData,
            [name]: value
        });
    };

    // Handle time slot changes
    const handleSlotChange = (index, e) => {
        const { name, value } = e.target;

        const updatedSlots = formData.availableSlots.map((slot, i) =>
            i === index ? { ...slot, [name]: value } : slot
        );

        setFormData({
            ...formData,
            availableSlots: updatedSlots
        });
    };

    // Add another time slot
    const addSlot = () => {
        setFormData({
            ...formData,
            availableSlots: [
                ...formData.availableSlots,
                { startsAt: '', endsAt: '' }
            ]
        });
    };

    // Remove a time slot
    const removeSlot = (index) => {
        setFormData({
            ...formData,
            availableSlots: formData.availableSlots.filter(
                (_, i) => i !== index
            )
        });
    };

    // Submit the listing to MongoDB
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (submitting) return;
        setMessage(null);

        // Validate required fields
        if (
            !formData.title.trim() ||
            !formData.subject.trim() ||
            !formData.description.trim()
        ) {
            setMessage({ tone: 'error', text: 'Please complete all required fields.' });
            return;
        }
        if (formData.availableSlots.length === 0) {
            setMessage({ tone: 'error', text: 'Please add at least one available time slot.' });
            return;
        }
        // Validate time slots
        const invalidSlot = formData.availableSlots.some(slot =>
            !slot.startsAt ||
            !slot.endsAt ||
            new Date(slot.endsAt) <= new Date(slot.startsAt)
        );

        if (invalidSlot) {
            setMessage({ tone: 'error', text: 'Please check your available time slots.' });
            return;
        }

        setSubmitting(true);
        try {

            // Send listing information to the backend
            await createListing(formData);

            // Display success message
            setMessage({ tone: 'success', text: 'Your tutoring listing was created successfully!' });

            // Clear the form after successful submission
            setFormData({
                title: '',
                subject: '',
                description: '',
                mode: 'Online',
                price: 0,
                availableSlots: [
                    {
                        startsAt: '',
                        endsAt: ''
                    }
                ]
            });

        } catch (error) {

            // Display error message
            setMessage({ tone: 'error', text: error.message });
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="listing-page listing-page--form">
            <PageHeader title="Create a Tutoring Listing"
                description="Describe what you teach and set times students can request." />
            <form className="ui-card listing-form" onSubmit={handleSubmit}>
                <ListingFields values={formData} onChange={handleChange} />
                <AvailabilityFields slots={formData.availableSlots} onChange={handleSlotChange}
                    onAdd={addSlot} onRemove={removeSlot} />
                {message && <Alert tone={message.tone}>{message.text}</Alert>}
                <div className="ui-actions">
                    <button type="submit" className="ui-button" disabled={submitting}>
                        {submitting ? 'Creating listing…' : 'Create Listing'}
                    </button>
                </div>
            </form>
        </div>
    );
}

export default CreateListing;
