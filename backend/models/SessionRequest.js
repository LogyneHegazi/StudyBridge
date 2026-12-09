
const mongoose = require('mongoose');

const sessionRequestSchema = new mongoose.Schema({
  listing: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'TutoringListing',
    required: true
  },

  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },

  slotId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true
  },

  scheduledAt: {
    type: Date,
    required: true
  },

  scheduledEndAt: {
    type: Date
  },

  message: {
    type: String,
    default: ''
  },

  // Price copied from the listing when the session is requested (0 = free).
  // Later price changes on the listing do not change what this student pays.
  price: {
    type: Number,
    min: 0,
    default: 0
  },

  status: {
    type: String,
    enum: ['Pending', 'Accepted', 'Rejected', 'Cancelled', 'Completed'],
    default: 'Pending'
  },

  calendarSync: {
    studentEventId: { type: String, default: null },
    tutorEventId: { type: String, default: null },
    syncedVersion: { type: Number, default: null },
    syncedStatus: { type: String, default: null },
    lastSyncedAt: { type: Date, default: null },
    lastError: { type: String, default: '' }
  }

}, { timestamps: true });

module.exports = mongoose.model('SessionRequest', sessionRequestSchema);

