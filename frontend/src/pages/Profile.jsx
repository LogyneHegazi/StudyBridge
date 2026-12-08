import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { authHeader, handleExpiredLogin } from '../services/auth';

const API = 'http://localhost:3000/api/profiles';

function Profile() {
  // One state per form field
  const [id, setId] = useState('');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [university, setUniversity] = useState('');
  const [major, setMajor] = useState('');
  const [academicYear, setAcademicYear] = useState('');
  const [academicBackground, setAcademicBackground] = useState('');
  const [subjects, setSubjects] = useState(''); // typed as "Python, Statistics"

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Puts the profile from the API into the form
  function fillForm(profile) {
    setId(profile.id);
    setEmail(profile.email);
    setName(profile.name);
    setUniversity(profile.university);
    setMajor(profile.major);
    setAcademicYear(profile.academicYear);
    setAcademicBackground(profile.academicBackground);
    setSubjects(profile.subjects.join(', ')); // ["Python", "Statistics"] becomes "Python, Statistics"
  }

  // Once, when the page opens: load my profile
  useEffect(() => {
    fetch(`${API}/me`, { headers: authHeader() })
      .then(async (res) => {
        if (handleExpiredLogin(res)) return; // token expired: already sent to login
        const data = await res.json();
        if (!res.ok) throw new Error(data.message);
        fillForm(data.profile);
      })
      .catch((err) => setError(err.message || 'Could not reach the server'))
      .finally(() => setLoading(false));
  }, []);

  async function handleSubmit(event) {
    event.preventDefault(); // stop the browser from reloading the page
    setError('');
    setSuccess('');

    try {
      const res = await fetch(`${API}/me`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeader() },
        body: JSON.stringify({ name, university, major, academicYear, academicBackground, subjects })
      });

      if (handleExpiredLogin(res)) return;

      const data = await res.json();
      if (!res.ok) throw new Error(data.message); // the API's own message

      fillForm(data.profile);
      setSuccess('Your profile was saved.');
    } catch (err) {
      setError(err.message || 'Could not reach the server');
    }
  }

  if (loading) return <p style={{ padding: '40px 20px' }}>Loading...</p>;

  return (
    <main style={{ padding: '40px 20px', maxWidth: '500px', margin: '0 auto', fontFamily: 'sans-serif' }}>
      <h2>My profile</h2>
      <p><strong>Email:</strong> {email}</p>

      {id && (
        <p>
          <Link to={`/tutors/${id}`}>See my public tutor profile</Link>
        </p>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <label htmlFor="name">Full name</label>
        <input id="name" value={name} required maxLength={100} onChange={(e) => setName(e.target.value)} style={{ padding: '10px' }} />

        <label htmlFor="university">University</label>
        <input id="university" value={university} maxLength={100} placeholder="e.g. GIU" onChange={(e) => setUniversity(e.target.value)} style={{ padding: '10px' }} />

        <label htmlFor="major">Major</label>
        <input id="major" value={major} maxLength={100} placeholder="e.g. Business Informatics" onChange={(e) => setMajor(e.target.value)} style={{ padding: '10px' }} />

        <label htmlFor="academicYear">Academic year</label>
        <input id="academicYear" value={academicYear} maxLength={30} placeholder="e.g. 3rd year" onChange={(e) => setAcademicYear(e.target.value)} style={{ padding: '10px' }} />

        <label htmlFor="academicBackground">Academic background</label>
        <textarea id="academicBackground" value={academicBackground} maxLength={1000} rows={4} placeholder="Courses you did well in, projects, experience..." onChange={(e) => setAcademicBackground(e.target.value)} style={{ padding: '10px' }} />

        <label htmlFor="subjects">Subjects I can teach (separate with commas)</label>
        <input id="subjects" value={subjects} maxLength={500} placeholder="e.g. Python, Statistics, Accounting" onChange={(e) => setSubjects(e.target.value)} style={{ padding: '10px' }} />

        {error && <p style={{ color: 'red', margin: 0 }}>{error}</p>}
        {success && <p style={{ color: 'green', margin: 0 }}>{success}</p>}

        <button type="submit" style={{ padding: '10px' }}>Save profile</button>
      </form>
    </main>
  );
}

export default Profile;
