const express = require('express');
const router = express.Router();

const protect = require('../middleware/auth');

const {
    createListing,
    getMyListings,
    updateListing,
    deactivateListing,
    reactivateListing,
    deleteListing
} = require('../controllers/tutoringListingController');

// Create a tutoring listing
// POST /api/listings requires a login. Save the signed-in tutor as owner and let MongoDB assign an ID to each embedded slot.
router.post('/', protect, createListing);

// Get the logged-in tutor's listings
// GET /api/listings/my-listings requires a login. Include inactive listings so their owner can edit or reactivate them from the dashboard.
router.get('/my-listings', protect, getMyListings);

// Update a tutoring listing
// PUT /api/listings/:id requires a login. Match submitted times to stored slot IDs and check pending or accepted bookings before saving.
router.put('/:id', protect, updateListing);

// Deactivate a tutoring listing
// PATCH /api/listings/:id/deactivate requires a login. Hide the tutor's listing from new searches while retaining its bookings.
router.patch('/:id/deactivate', protect, deactivateListing);

// Reactivate a tutoring listing
// PATCH /api/listings/:id/reactivate requires a login. Make an owned listing visible again without assigning new slot IDs.
router.patch('/:id/reactivate', protect, reactivateListing);

// Delete a tutoring listing
// DELETE /api/listings/:id requires a login. Check ownership and booking history before deletion. These checks and the delete are separate database calls.
router.delete('/:id', protect, deleteListing);

module.exports = router;