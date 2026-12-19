const mongoose = require('mongoose');
const User = require('../models/User');
const TutoringListing = require('../models/TutoringListing');

// Checks one text field from the form.
// Returns an error message, or an empty text if the value is fine.
// Check one profile field before allowing it into the database update.
const checkText = (value, label, maxLength) => {
  if (typeof value !== 'string') {
    return `${label} must be text`;
  }
  if (value.trim().length > maxLength) {
    return `${label} must be ${maxLength} characters or less`;
  }
  return '';
};

// GET /api/profiles/me  (needs a token)
// The logged-in user's own profile, for the Profile page
// Load private account details for the owner to edit.
const getMyProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(401).json({ message: 'Please log in again' });
    }

    res.status(200).json({
      profile: {
        id: user._id,
        name: user.name,
        email: user.email,
        university: user.university,
        major: user.major,
        academicYear: user.academicYear,
        academicBackground: user.academicBackground,
        subjects: user.subjects
      }
    });
  } catch (error) {
    console.error('Get profile error:', error);
    res.status(500).json({ message: 'Could not load your profile' });
  }
};

// PUT /api/profiles/me  (needs a token)
// Saves the Profile page form
// Validate the editable fields and use the login ID to choose which profile changes.
const updateMyProfile = async (req, res) => {
  try {
    const { name, university, major, academicYear, academicBackground, subjects } = req.body || {};

    // Every field must be sent, and must be text that is not too long
    const error =
      checkText(name, 'Name', 100) ||
      checkText(university, 'University', 100) ||
      checkText(major, 'Major', 100) ||
      checkText(academicYear, 'Academic year', 30) ||
      checkText(academicBackground, 'Academic background', 1000) ||
      checkText(subjects, 'Subjects', 500);

    if (error) {
      return res.status(400).json({ message: error });
    }

    if (name.trim() === '') {
      return res.status(400).json({ message: 'Name cannot be empty' });
    }

    // "Python, Statistics, " becomes ["Python", "Statistics"]
    const subjectList = subjects
      .split(',')
      .map((subject) => subject.trim())
      .filter((subject) => subject !== '');

    // Enforce the subject limit on the server even if a request bypasses the profile form.
    if (subjectList.length > 10) {
      return res.status(400).json({ message: 'You can add up to 10 subjects' });
    }

    // The id comes from the token, never from the form: you can only edit your own profile
    // Update the signed-in user's editable fields and return the saved values to the form.
    const user = await User.findByIdAndUpdate(
      req.user.id,
      {
        name: name.trim(),
        university: university.trim(),
        major: major.trim(),
        academicYear: academicYear.trim(),
        academicBackground: academicBackground.trim(),
        subjects: subjectList
      },
      { new: true } // send back the user after the update
    );

    if (!user) {
      return res.status(401).json({ message: 'Please log in again' });
    }

    res.status(200).json({
      profile: {
        id: user._id,
        name: user.name,
        email: user.email,
        university: user.university,
        major: user.major,
        academicYear: user.academicYear,
        academicBackground: user.academicBackground,
        subjects: user.subjects
      }
    });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ message: 'Could not save your profile' });
  }
};

// GET /api/profiles/:id  (needs a token)
// A tutor's public profile and their active listings, for any logged-in student
// Build a student-facing profile with teaching details and listings, keeping private fields out.
const getTutorProfile = async (req, res) => {
  try {
    const id = req.params.id;

    // "abc" can never be a MongoDB id: not found
    if (!mongoose.isValidObjectId(id)) {
      return res.status(404).json({ message: 'Tutor not found' });
    }

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({ message: 'Tutor not found' });
    }

    // The connection between a tutor and their listings: listing.tutor is the tutor's _id
    // Show visitors the tutor's active offers, keeping inactive listings in the owner's dashboard.
    const listings = await TutoringListing.find({ tutor: id, isActive: true });

    // No email here: it is private
    res.status(200).json({
      profile: {
        id: user._id,
        name: user.name,
        university: user.university,
        major: user.major,
        academicYear: user.academicYear,
        academicBackground: user.academicBackground,
        subjects: user.subjects
      },
      listings
    });
  } catch (error) {
    console.error('Get tutor profile error:', error);
    res.status(500).json({ message: 'Could not load this tutor profile' });
  }
};

module.exports = { getMyProfile, updateMyProfile, getTutorProfile };
