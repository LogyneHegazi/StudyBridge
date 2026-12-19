
const mongoose = require('mongoose');

// A request connects one student to a listing. Follow the listing's tutor reference to find the teacher.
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

  // This ID points inside the listing's availableSlots array rather than a separate collection.
  slotId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true
  },

  // Keep a copy of the chosen times so the original schedule can still be displayed later.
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

  // The schema lists allowed states. The controllers decide which changes between them are legal.
  status: {
    type: String,
    enum: ['Pending', 'Accepted', 'Rejected', 'Cancelled', 'Completed'],
    default: 'Pending'
  },

  // Keep separate event references because each participant can connect a different calendar.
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

