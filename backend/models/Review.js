const mongoose = require('mongoose');

const reviewSchema = new mongoose.Schema({
  // unique: one review per session. The database index also stops two
  // submissions that arrive at the same time from both being saved.
  sessionRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'SessionRequest', required: true, unique: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  tutor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  rating: {
    type: Number,
    required: true,
    min: 1,
    max: 5,
    validate: { validator: Number.isInteger, message: 'Rating must be a whole number from 1 to 5' }
  },
  comment: { type: String, required: true, trim: true, minlength: 1, maxlength: 1000 }
}, { timestamps: true });

module.exports = mongoose.model('Review', reviewSchema);
