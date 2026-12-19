const mongoose = require('mongoose');

// Each offer belongs to one User. Controllers compare that reference with the login ID before changing it.
const tutoringListingSchema = new mongoose.Schema({

    tutor: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },

    // These fields supply the searchable title and subject and the explanation shown on the catalog card.
    title: {
        type: String,
        required: true
    },

    subject: {
        type: String,
        required: true
    },

    description: {
        type: String,
        required: true
    },

    // Restrict teaching mode to the values used by the listing form.
    mode: {
        type: String,
        enum: ['Online', 'OnCampus'],
        required: true
    },

    // Price per session in EGP. 0 means the session is free.
    price: {
        type: Number,
        min: 0,
        default: 0
    },

    // Mongoose gives each embedded time range its own ID. A booking stores that ID to identify the chosen slot.
    availableSlots: [{
        startsAt: {
            type: Date,
            required: true
        },

        endsAt: {
            type: Date,
            required: true
        }
    }],

    // Hiding a listing keeps the document available to existing bookings.
    isActive: {
        type: Boolean,
        default: true
    }

}, { timestamps: true });

module.exports = mongoose.model(
    'TutoringListing',
    tutoringListingSchema
);
