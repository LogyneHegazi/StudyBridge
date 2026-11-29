const SessionRequest = require('../models/SessionRequest');
const TutoringListing = require('../models/TutoringListing');

// 1. Get all available tutoring listings
const getAvailableListings = async (req, res) => {
    try {
        const listings = await TutoringListing.find({ isActive: true })
            .populate('tutor', 'name email')
            .sort({ createdAt: -1 });

        res.status(200).json({
            message: 'Available tutoring listings retrieved successfully',
            listings
        });
    } catch (error) {
        console.error('Get available listings error:', error);
        res.status(500).json({ message: 'Server error while retrieving tutoring listings.' });
    }
};

// 2. Request a tutoring session
const createSessionRequest = async (req, res) => {
    try {
        const { listingId, slotId, message } = req.body;

        if (!listingId || !slotId) {
            return res.status(400).json({ message: 'Listing ID and time slot ID are required.' });
        }

        const listing = await TutoringListing.findOne({ _id: listingId, isActive: true });
        if (!listing) {
            return res.status(404).json({ message: 'Tutoring listing not found or inactive.' });
        }

        if (listing.tutor.toString() === req.user.id) {
            return res.status(400).json({ message: 'You cannot request your own tutoring session.' });
        }

        const selectedSlot = listing.availableSlots.id(slotId);
        if (!selectedSlot) {
            return res.status(404).json({ message: 'Selected time slot not found.' });
        }

        const existingRequest = await SessionRequest.findOne({
            listing: listingId,
            slotId: slotId,
            status: { $in: ['Pending', 'Accepted'] }
        });

        if (existingRequest) {
            return res.status(400).json({ message: 'This time slot has already been requested.' });
        }

        const sessionRequest = await SessionRequest.create({
            listing: listingId,
            student: req.user.id,
            slotId: slotId,
            scheduledAt: selectedSlot.startsAt,
            message: message?.trim() || ''
        });

        res.status(201).json({
            message: 'Tutoring session requested successfully!',
            sessionRequest
        });
    } catch (error) {
        console.error('Create session request error:', error);
        res.status(500).json({ message: 'Server error while creating session request.' });
    }
};

// 3. Get the logged-in student's session requests
const getMySessions = async (req, res) => {
    try {
        const sessions = await SessionRequest.find({ student: req.user.id })
            .populate({
                path: 'listing',
                select: 'title subject description mode tutor availableSlots',
                populate: {
                    path: 'tutor',
                    select: 'name email'
                }
            })
            .sort({ createdAt: -1 });

        res.status(200).json({
            message: 'Your session requests retrieved successfully',
            sessions
        });
    } catch (error) {
        console.error('Get my sessions error:', error);
        res.status(500).json({ message: 'Server error while retrieving your sessions.' });
    }
};

// 4. Reschedule a tutoring session (Use Case 5)
const rescheduleSessionRequest = async (req, res) => {
    try {
        const { slotId } = req.body;
        if (!slotId) {
            return res.status(400).json({ message: 'Please select a new time slot.' });
        }

        const sessionRequest = await SessionRequest.findById(req.params.id);
        if (!sessionRequest) {
            return res.status(404).json({ message: 'Session request not found.' });
        }

        if (sessionRequest.student.toString() !== req.user.id) {
            return res.status(403).json({ message: 'Not authorized to reschedule this session.' });
        }

        if (!['Pending', 'Accepted'].includes(sessionRequest.status)) {
            return res.status(400).json({
                message: `Cannot reschedule a session with status "${sessionRequest.status}".`
            });
        }

        if (sessionRequest.slotId.toString() === slotId) {
            return res.status(400).json({
                message: 'Please choose a different time slot than your current booking.'
            });
        }

        const listing = await TutoringListing.findOne({
            _id: sessionRequest.listing,
            isActive: true
        });
        if (!listing) {
            return res.status(404).json({ message: 'Tutoring listing not found or inactive.' });
        }

        const newSlot = listing.availableSlots.id(slotId);
        if (!newSlot) {
            return res.status(404).json({ message: 'Selected time slot not found.' });
        }

        const conflictingRequest = await SessionRequest.findOne({
            _id: { $ne: sessionRequest._id },
            listing: listing._id,
            slotId: slotId,
            status: { $in: ['Pending', 'Accepted'] }
        });

        if (conflictingRequest) {
            return res.status(400).json({ message: 'This time slot has already been booked.' });
        }

        sessionRequest.slotId = slotId;
        sessionRequest.scheduledAt = newSlot.startsAt;
        sessionRequest.status = 'Pending';
        await sessionRequest.save();

        res.status(200).json({
            message: 'Session rescheduled successfully! Status reset to Pending.',
            sessionRequest
        });
    } catch (error) {
        console.error('Reschedule session error:', error);
        res.status(500).json({ message: 'Server error while rescheduling session.' });
    }
};

// 5. Cancel a tutoring session (Use Case 5)
const cancelSessionRequest = async (req, res) => {
    try {
        const sessionRequest = await SessionRequest.findById(req.params.id);
        if (!sessionRequest) {
            return res.status(404).json({ message: 'Session request not found.' });
        }

        if (sessionRequest.student.toString() !== req.user.id) {
            return res.status(403).json({ message: 'Not authorized to cancel this session.' });
        }

        if (!['Pending', 'Accepted'].includes(sessionRequest.status)) {
            return res.status(400).json({
                message: `Cannot cancel a session with status "${sessionRequest.status}".`
            });
        }

        sessionRequest.status = 'Cancelled';
        await sessionRequest.save();

        res.status(200).json({
            message: 'Session cancelled successfully.',
            sessionRequest
        });
    } catch (error) {
        console.error('Cancel session error:', error);
        res.status(500).json({ message: 'Server error while cancelling session.' });
    }
};

module.exports = {
    getAvailableListings,
    createSessionRequest,
    getMySessions,
    rescheduleSessionRequest,
    cancelSessionRequest
};