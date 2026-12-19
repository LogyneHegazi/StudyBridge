const express = require('express');
const {
  createReview,
  getMyReviews,
  getTutorReviews,
  getTutorSummaries,
  updateReview,
  deleteReview
} = require('../controllers/reviewController');
const protect = require('../middleware/auth');

const router = express.Router();

// POST /api/reviews requires a login. Use the completed booking to establish who may review whom and prevent a second review.
router.post('/', protect, createReview);
// GET /api/reviews/mine requires a login. Load reviews by the current student for the edit and delete screen.
router.get('/mine', protect, getMyReviews);
// Public: anyone can read a tutor's reviews and ratings
// GET /api/reviews/summaries is accessible without a login. Look up ratings for several catalog cards in a single request.
router.get('/summaries', getTutorSummaries);
// GET /api/reviews/tutor/:tutorId is accessible without a login. Return a tutor's reviews for visitors reading the profile.
router.get('/tutor/:tutorId', getTutorReviews);
// PUT /api/reviews/:id requires a login. Check authorship and validate the new rating and comment before saving changes.
router.put('/:id', protect, updateReview);
// DELETE /api/reviews/:id requires a login. Check the student owns this review before removing it.
router.delete('/:id', protect, deleteReview);

module.exports = router;
