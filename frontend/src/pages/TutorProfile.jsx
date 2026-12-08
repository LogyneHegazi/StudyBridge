import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { authHeader, handleExpiredLogin } from '../services/auth';
import TutorReviews from '../components/TutorReviews';

function TutorProfile() {
  // The tutor's id from the address, e.g. /tutors/6aded97a...
  const { id } = useParams();

  const [profile, setProfile] = useState(null);
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Load the profile when the page opens, and again if the id in the address changes
  useEffect(() => {
    fetch(`http://localhost:3000/api/profiles/${id}`, { headers: authHeader() })
      .then(async (res) => {
        if (handleExpiredLogin(res)) return;
        const data = await res.json();
        if (!res.ok) throw new Error(data.message); // e.g. "Tutor not found"
        setProfile(data.profile);
        setListings(data.listings);
      })
      .catch((err) => setError(err.message || 'Could not reach the server'))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <p style={{ padding: '40px 20px' }}>Loading...</p>;
  if (error) return <p style={{ padding: '40px 20px', color: 'red' }}>{error}</p>;
  if (!profile) return null;

  return (
    <main style={{ padding: '40px 20px', maxWidth: '700px', margin: '0 auto', fontFamily: 'sans-serif' }}>
      <h2>{profile.name}</h2>

      <p><strong>University:</strong> {profile.university || 'Not added yet'}</p>
      <p><strong>Major:</strong> {profile.major || 'Not added yet'}</p>
      <p><strong>Academic year:</strong> {profile.academicYear || 'Not added yet'}</p>

      <h3>Academic background</h3>
      <p>{profile.academicBackground || 'Not added yet'}</p>

      <h3>Subject specialties</h3>
      {profile.subjects.length === 0 ? (
        <p>Not added yet</p>
      ) : (
        <p>{profile.subjects.join(' · ')}</p>
      )}

      <h3>Tutoring listings</h3>
      {listings.length === 0 ? (
        <p>This tutor has no active listings right now.</p>
      ) : (
        listings.map((listing) => (
          <div key={listing._id} style={{ borderTop: '1px solid #ccc', padding: '10px 0' }}>
            <p style={{ margin: 0 }}><strong>{listing.title}</strong></p>
            <p style={{ margin: '5px 0' }}>Subject: {listing.subject} · Mode: {listing.mode}</p>
            <p style={{ margin: 0 }}>{listing.description}</p>
          </div>
        ))
      )}
      <p><Link to="/browse-listings">Book a session in Browse Listings</Link></p>

      <TutorReviews tutorId={profile.id} />
    </main>
  );
}

export default TutorProfile;
