
const SessionRequest = require('../models/SessionRequest');
const TutoringListing = require('../models/TutoringListing');

// UC4: Get incoming requests for the logged-in tutor
const getIncomingRequests = async (req, res) => {
    try {
        const listings = await TutoringListing.find({
            tutor: req.user.id
        }).select('_id');

        const listingIds = listings.map(listing => listing._id);

        const requests = await SessionRequest.find({
            listing: { $in: listingIds }
        })
        .populate('student', 'name email')
        .populate('listing', 'title subject mode')
        .sort({ createdAt: -1 });

        res.status(200).json({ requests });

    } catch (error) {
        res.status(500).json({
            message: 'Failed to retrieve incoming requests.'
        });
    }
};

// UC4: Accept, reject or complete a tutoring request
const updateRequestStatus = async (req, res) => {
    try {
        const { status } = req.body;

        const request = await SessionRequest
            .findById(req.params.id)
            .populate('listing');

        // Check whether the request exists
        if (!request || !request.listing) {
            return res.status(404).json({
                message: 'Session request not found.'
            });
        }

        // Check that the logged-in tutor owns the listing
        if (request.listing.tutor.toString() !== req.user.id) {
            return res.status(403).json({
                message: 'You are not authorized.'
            });
        }

        // Validate status transitions
        const validTransition =
            (request.status === 'Pending' &&
                ['Accepted', 'Rejected'].includes(status)) ||
            (request.status === 'Accepted' &&
                status === 'Completed');

        if (!validTransition) {
            return res.status(400).json({
                message: 'Invalid status change.'
            });
        }

        // Check time-slot conflicts before accepting
        if (status === 'Accepted') {

            const slot = request.listing.availableSlots.id(
                request.slotId
            );

            if (!request.listing.isActive || !slot) {
                return res.status(409).json({
                    message: 'This time slot is no longer available.'
                });
            }

            if (slot.startsAt.getTime() !==
                request.scheduledAt.getTime()) {
                return res.status(409).json({
                    message: 'The selected time slot has changed.'
                });
            }

            // Find all listings belonging to the tutor
            const tutorListings = await TutoringListing.find({
                tutor: req.user.id
            }).select('_id');

            const listingIds = tutorListings.map(
                listing => listing._id
            );

            // Find potentially conflicting bookings
            const bookedRequests = await SessionRequest.find({
                _id: { $ne: request._id },
                listing: { $in: listingIds },
                status: { $in: ['Accepted', 'Completed'] },
                scheduledAt: { $lt: slot.endsAt }
            }).populate('listing', 'availableSlots');

            for (const booking of bookedRequests) {

                const bookedSlot = booking.listing?.availableSlots.id(
                    booking.slotId
                );

                if (!bookedSlot) {
                    return res.status(409).json({
                        message: 'An existing booking has a missing slot.'
                    });
                }

                const overlaps =
                    slot.startsAt < bookedSlot.endsAt &&
                    slot.endsAt > bookedSlot.startsAt;

                if (overlaps) {
                    return res.status(409).json({
                        message: 'This time conflicts with another booking.'
                    });
                }
            }
        }

        // Update the existing request in MongoDB
        const updatedRequest = await SessionRequest.findOneAndUpdate(
            {
                _id: request._id,
                status: request.status,
                slotId: request.slotId
            },
            { status },
            { new: true, runValidators: true }
        );

        if (!updatedRequest) {
            return res.status(409).json({
                message: 'The request has changed. Please refresh.'
            });
        }

        res.status(200).json({
            message: `Request ${status.toLowerCase()} successfully.`,
            request: updatedRequest
        });

    } catch (error) {

        if (error.name === 'CastError') {
            return res.status(400).json({
                message: 'Invalid request ID.'
            });
        }

        if (error.code === 11000) {
            return res.status(409).json({
                message: 'This slot is already booked.'
            });
        }

        res.status(500).json({
            message: 'Failed to update request status.'
        });
    }
};

module.exports = {
    getIncomingRequests,
    updateRequestStatus
};
