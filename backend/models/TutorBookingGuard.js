const mongoose = require('mongoose');

// The tutor ID is the primary key, so all approvals for a tutor write the same document.
const tutorBookingGuardSchema = new mongoose.Schema({
    _id: mongoose.Schema.Types.ObjectId,
    // Incrementing this number creates a shared write that competing transactions can detect.
    revision: { type: Number, required: true }
}, { versionKey: false });

module.exports = mongoose.model('TutorBookingGuard', tutorBookingGuardSchema);
