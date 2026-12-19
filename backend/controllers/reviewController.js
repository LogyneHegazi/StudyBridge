const mongoose = require('mongoose');
const Review = require('../models/Review');
const SessionRequest = require('../models/SessionRequest');

const MAX_COMMENT_LENGTH = 1000;

// Returns an error message, or '' when the rating is fine.
// Only whole numbers 1, 2, 3, 4 or 5 are allowed ("5", 4.5 and true are rejected).
// Accept only whole stars from one to five, including when a caller bypasses the form.
const checkRating = (rating) => {
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return 'Rating must be a whole number from 1 to 5';
  }
  return '';
};

// Returns an error message, or '' when the comment is fine.
// Empty comments and comments made only of spaces are rejected.
// Check the review text before saving it so blank or oversized comments get useful feedback.
const checkComment = (comment) => {
  if (typeof comment !== 'string' || comment.trim() === '') {
    return 'Please write a comment';
  }
  if (comment.trim().length > MAX_COMMENT_LENGTH) {
    return `Comment must be ${MAX_COMMENT_LENGTH} characters or less`;
  }
  return '';
};

// Average rating and number of reviews for each tutor id in the list.
// Returns { "<tutorId>": { average: 4.5, count: 2 }, ... }
// Group reviews by tutor in MongoDB so the catalog can show averages without downloading every comment.
const getRatingSummaries = async (tutorIds) => {
  const ids = tutorIds.map((id) => new mongoose.Types.ObjectId(String(id)));
  // A group in this query represents one tutor, so each can get a separate average and review count.
  const rows = await Review.aggregate([
    { $match: { tutor: { $in: ids } } },
    { $group: { _id: '$tutor', average: { $avg: '$rating' }, count: { $sum: 1 } } }
  ]);

  const summaries = {};
  for (const id of ids) {
    summaries[String(id)] = { average: null, count: 0 };
  }
  for (const row of rows) {
    summaries[String(row._id)] = { average: Math.round(row.average * 10) / 10, count: row.count };
  }
  return summaries;
};

// POST /api/reviews  (needs a token)
// Body: { sessionRequest, rating, comment }
// The student and tutor are NEVER taken from the request body:
// the student comes from the login token, the tutor from the booking's listing.
// Use the completed booking to establish who may review whom and prevent a second review.
const createReview = async (req, res) => {
  try {
    const { sessionRequest, rating, comment } = req.body || {};

    if (typeof sessionRequest !== 'string' || !mongoose.isObjectIdOrHexString(sessionRequest)) {
      return res.status(400).json({ message: 'A valid session is required' });
    }

    const inputError = checkRating(rating) || checkComment(comment);
    if (inputError) {
      return res.status(400).json({ message: inputError });
    }

    // 1. The session must exist
    // Follow the booking's listing reference to find the actual tutor.
    const booking = await SessionRequest.findById(sessionRequest)
      .select('student status listing')
      .populate({ path: 'listing', select: 'tutor' });

    if (!booking) {
      return res.status(404).json({ message: 'Session not found' });
    }

    // 2. It must be the logged-in student's own session
    // Check ownership before revealing whether this session qualifies for a review.
    if (String(booking.student) !== req.user.id) {
      return res.status(403).json({ message: 'You can only review your own sessions' });
    }

    // 3. Only completed sessions can be reviewed
    if (booking.status !== 'Completed') {
      return res.status(400).json({ message: 'You can only review a session after it is completed' });
    }

    // 4. The tutor is whoever owns the listing that was booked
    const tutorId = booking.listing?.tutor;
    if (!tutorId) {
      return res.status(409).json({ message: 'The tutor for this session could not be found' });
    }

    if (String(tutorId) === req.user.id) {
      return res.status(400).json({ message: 'You cannot review yourself' });
    }

    // 5. Friendly message for the normal case; the unique index below
    //    still catches two submissions that arrive at the same moment.
    // Give early feedback for a repeat submission. The database index also catches two requests arriving together.
    if (await Review.exists({ sessionRequest: booking._id })) {
      return res.status(409).json({ message: 'You already reviewed this session' });
    }

    const review = await Review.create({
      sessionRequest: booking._id,
      student: req.user.id,
      tutor: tutorId,
      rating,
      comment: comment.trim()
    });

    res.status(201).json({ review });
  } catch (error) {
    // 11000 = duplicate key: another request saved a review for this session first
    // MongoDB uses code 11000 for a duplicate key. HTTP 409 tells the page this session already has feedback.
    if (error.code === 11000) {
      return res.status(409).json({ message: 'You already reviewed this session' });
    }
    if (error.name === 'ValidationError' || error.name === 'CastError') {
      return res.status(400).json({ message: 'Please check your rating and comment' });
    }
    console.error('Create review error:', error);
    res.status(500).json({ message: 'Could not save your review' });
  }
};

// GET /api/reviews/mine  (needs a token)
// All the reviews the logged-in student has written
// Load reviews by the current student for the edit and delete screen.
const getMyReviews = async (req, res) => {
  try {
    // Filter by the login ID to return only reviews the current student can manage.
    const reviews = await Review.find({ student: req.user.id })
      .populate('tutor', 'name')
      .populate({ path: 'sessionRequest', select: 'listing scheduledAt', populate: { path: 'listing', select: 'title subject' } })
      .sort({ createdAt: -1 });

    res.status(200).json({ reviews });
  } catch (error) {
    console.error('Get my reviews error:', error);
    res.status(500).json({ message: 'Could not load your reviews' });
  }
};

// GET /api/reviews/tutor/:tutorId
// All the reviews of one tutor plus their average rating, shown on their profile
// Return a tutor's reviews for visitors reading the profile.
const getTutorReviews = async (req, res) => {
  try {
    const { tutorId } = req.params;
    if (!mongoose.isObjectIdOrHexString(tutorId)) {
      return res.status(400).json({ message: 'Invalid tutor id' });
    }

    // Fetch the comments and overall rating in parallel because neither query needs the other's result.
    const [reviews, summaries] = await Promise.all([
      Review.find({ tutor: tutorId })
        .populate('student', 'name')
        .sort({ createdAt: -1 }),
      getRatingSummaries([tutorId])
    ]);

    res.status(200).json({ reviews, summary: summaries[String(tutorId)] });
  } catch (error) {
    console.error('Get tutor reviews error:', error);
    res.status(500).json({ message: 'Could not load reviews for this tutor' });
  }
};

// GET /api/reviews/summaries?tutorIds=id1,id2
// Average rating and review count for several tutors, shown on the listing cards
// Look up ratings for several catalog cards in a single request.
const getTutorSummaries = async (req, res) => {
  try {
    const raw = typeof req.query.tutorIds === 'string' ? req.query.tutorIds : '';
    const tutorIds = [...new Set(raw.split(',').map((id) => id.trim()).filter(Boolean))];

    // Limit the number of tutors in a single query and reject malformed IDs before aggregation.
    if (tutorIds.length > 100 || tutorIds.some((id) => !mongoose.isObjectIdOrHexString(id))) {
      return res.status(400).json({ message: 'Invalid tutor ids' });
    }

    const summaries = tutorIds.length ? await getRatingSummaries(tutorIds) : {};
    res.status(200).json({ summaries });
  } catch (error) {
    console.error('Get rating summaries error:', error);
    res.status(500).json({ message: 'Could not load tutor ratings' });
  }
};

// PUT /api/reviews/:id  (needs a token)
// Only the student who wrote the review can edit it
// Check authorship and validate the new rating and comment before saving changes.
const updateReview = async (req, res) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) {
      return res.status(400).json({ message: 'Invalid review id' });
    }

    const { rating, comment } = req.body || {};
    // An edit may supply just one field. Only the submitted fields need validation.
    if (rating === undefined && comment === undefined) {
      return res.status(400).json({ message: 'Send a new rating or comment' });
    }

    const inputError =
      (rating !== undefined && checkRating(rating)) ||
      (comment !== undefined && checkComment(comment));
    if (inputError) {
      return res.status(400).json({ message: inputError });
    }

    const review = await Review.findById(req.params.id);
    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    // A tutor can read a review about them, but only the student who wrote it can make changes.
    if (review.student.toString() !== req.user.id) {
      return res.status(403).json({ message: 'You can only edit your own reviews' });
    }

    if (rating !== undefined) review.rating = rating;
    if (comment !== undefined) review.comment = comment.trim();

    await review.save();

    res.status(200).json({ review });
  } catch (error) {
    if (error.name === 'ValidationError' || error.name === 'CastError') {
      return res.status(400).json({ message: 'Please check your rating and comment' });
    }
    console.error('Update review error:', error);
    res.status(500).json({ message: 'Could not update your review' });
  }
};

// DELETE /api/reviews/:id  (needs a token)
// Only the student who wrote the review can delete it
// Check the student owns this review before removing it.
const deleteReview = async (req, res) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) {
      return res.status(400).json({ message: 'Invalid review id' });
    }

    const review = await Review.findById(req.params.id);
    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    // Check the author again for deletion because a caller can bypass the buttons on My Reviews.
    if (review.student.toString() !== req.user.id) {
      return res.status(403).json({ message: 'You can only delete your own reviews' });
    }

    await review.deleteOne();

    res.status(200).json({ message: 'Review deleted' });
  } catch (error) {
    console.error('Delete review error:', error);
    res.status(500).json({ message: 'Could not delete your review' });
  }
};

module.exports = {
  createReview,
  getMyReviews,
  getTutorReviews,
  getTutorSummaries,
  updateReview,
  deleteReview,
  getRatingSummaries,
  checkRating,
  checkComment
};
