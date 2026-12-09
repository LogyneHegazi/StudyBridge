const mongoose = require('mongoose');

const tutoringListingSchema = new mongoose.Schema({

    tutor: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },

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

    isActive: {
        type: Boolean,
        default: true
    }

}, { timestamps: true });

module.exports = mongoose.model(
    'TutoringListing',
    tutoringListingSchema
);
