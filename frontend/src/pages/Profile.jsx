import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { authHeader, handleExpiredLogin } from '../services/auth';
import { TutorAvatar } from '../components/listings/ListingMeta';
import Alert from '../components/ui/Alert';
import FormField from '../components/ui/FormField';
import PageHeader from '../components/ui/PageHeader';
import PageState from '../components/ui/PageState';
import './Profile.css';

const API = 'http://localhost:3000/api/profiles/me';

function profileFields(profile) {
    return {
        name: profile.name ?? '',
        university: profile.university ?? '',
        major: profile.major ?? '',
        academicYear: profile.academicYear ?? '',
        academicBackground: profile.academicBackground ?? '',
        subjects: profile.subjects?.join(', ') ?? '',
    };
}

export default function Profile() {
    const [profile, setProfile] = useState(null);
    const [fields, setFields] = useState(null);
    const [loading, setLoading] = useState(true);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const saving = useRef(false);

    function fillForm(data) {
        setProfile(data);
        setFields(profileFields(data));
    }

    useEffect(() => {
        const controller = new AbortController();
        fetch(API, { headers: authHeader(), signal: controller.signal })
            .then(async response => {
                if (controller.signal.aborted || handleExpiredLogin(response)) return;
                const data = await response.json();
                if (!response.ok) throw new Error(data.message);
                if (!controller.signal.aborted) fillForm(data.profile);
            })
            .catch(error => {
                if (!controller.signal.aborted) setError(error.message || 'Could not load your profile.');
            })
            .finally(() => {
                if (!controller.signal.aborted) setLoading(false);
            });
        return () => controller.abort();
    }, []);

    function changeField(event) {
        const { name, value } = event.target;
        setFields(previous => ({ ...previous, [name]: value }));
    }

    async function handleSubmit(event) {
        event.preventDefault();
        if (saving.current) return;
        saving.current = true;
        setPending(true);
        setError('');
        setSuccess('');

        try {
            const response = await fetch(API, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', ...authHeader() },
                body: JSON.stringify(fields),
            });
            if (handleExpiredLogin(response)) return;
            const data = await response.json();
            if (!response.ok) throw new Error(data.message);
            fillForm(data.profile);
            setSuccess('Your profile was saved.');
        } catch (error) {
            setError(error.message || 'Could not reach the server.');
        } finally {
            saving.current = false;
            setPending(false);
        }
    }

    return (
        <div className="profile-page">
            <PageHeader title="My Profile" description="Manage the account and academic details you share on Study Bridge." />
            {loading && <PageState kind="loading" title="Loading your profile…" />}
            {!loading && !profile && <PageState kind="error" title="Profile unavailable" description={error} />}
            {profile && fields && (
                <div className="profile-layout">
                    <aside className="ui-card profile-identity" aria-label="Profile overview">
                        <TutorAvatar name={profile.name} />
                        <h2>{profile.name}</h2>
                        <p className="profile-email">{profile.email}</p>
                        <dl>
                            <div><dt>University</dt><dd>{profile.university || 'Not added yet'}</dd></div>
                            <div><dt>Major</dt><dd>{profile.major || 'Not added yet'}</dd></div>
                            <div><dt>Academic year</dt><dd>{profile.academicYear || 'Not added yet'}</dd></div>
                        </dl>
                        {profile.id && <Link className="ui-button ui-button--secondary" to={`/tutors/${profile.id}`}>
                            Preview tutor profile
                        </Link>}
                    </aside>
                    <form className="ui-card profile-form" onSubmit={handleSubmit}>
                        <fieldset disabled={pending}>
                            <legend>Personal information</legend>
                            <FormField label="Full name">
                                <input name="name" autoComplete="name" value={fields.name} maxLength={100} required onChange={changeField} />
                            </FormField>
                        </fieldset>
                        <fieldset disabled={pending}>
                            <legend>Academic information</legend>
                            <div className="profile-academic-fields">
                                <FormField label="University">
                                    <input name="university" value={fields.university} maxLength={100} onChange={changeField} />
                                </FormField>
                                <FormField label="Major">
                                    <input name="major" value={fields.major} maxLength={100} onChange={changeField} />
                                </FormField>
                            </div>
                            <FormField label="Academic year">
                                <input name="academicYear" value={fields.academicYear} maxLength={30} onChange={changeField} />
                            </FormField>
                            <FormField label="Academic background" help="Mention relevant courses, projects, or experience.">
                                <textarea name="academicBackground" value={fields.academicBackground} maxLength={1000}
                                    rows="4" onChange={changeField} />
                            </FormField>
                        </fieldset>
                        <fieldset disabled={pending}>
                            <legend>Teaching information</legend>
                            <FormField label="Subjects I can teach" help="Enter up to 10 subjects separated by commas.">
                                <input name="subjects" value={fields.subjects} maxLength={500} onChange={changeField} />
                            </FormField>
                        </fieldset>
                        {error && <Alert tone="error">{error}</Alert>}
                        {success && <Alert tone="success">{success}</Alert>}
                        <div className="ui-actions">
                            <button type="submit" className="ui-button" disabled={pending}>
                                {pending ? 'Saving…' : 'Save Changes'}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
