const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, select: false }, // stored hashed, never as plain text

  // Tutor profile: empty at registration, filled in later on the Profile page
  university: { type: String, default: '' },
  major: { type: String, default: '' },
  academicYear: { type: String, default: '' },
  academicBackground: { type: String, default: '' },
  subjects: { type: [String], default: [] }, // subject specialties, e.g. ["Python", "Statistics"]

  // Google Calendar OAuth connection (tokens hidden from default queries)
  googleCalendar: {
    connected: { type: Boolean, default: false },
    email: { type: String, default: '' },
    calendarId: { type: String, default: 'primary' },
    accessToken: { type: String, default: '', select: false },
    refreshToken: { type: String, default: '', select: false },
    tokenExpiry: { type: Date, default: null }
  }
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);
