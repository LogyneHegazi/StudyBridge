import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { authHeader, handleExpiredLogin } from '../services/auth';
import TutorReviews from '../components/TutorReviews';
import PriceTag from '../components/payments/PriceTag';
import { ListingMode, TutorAvatar } from '../components/listings/ListingMeta';
import PageHeader from '../components/ui/PageHeader';
import PageState from '../components/ui/PageState';
import './Listings.css';
import './TutorProfile.css';

// Use the route's tutor ID to fetch teaching details and show the matching listings and reviews.
export default function TutorProfile() {
    const { id } = useParams();
    // Keep the response tied to the requested tutor while a different profile may be loading.
    const [result, setResult] = useState(null);

    // Reload when navigation selects a different tutor and cancel the previous request.
    useEffect(() => {
        const controller = new AbortController();

        fetch(`http://localhost:3000/api/profiles/${id}`, {
            headers: authHeader(),
            signal: controller.signal,
        })
            // Read the selected tutor's response before deciding whether to show a profile or an error.
            .then(async response => {
                if (controller.signal.aborted || handleExpiredLogin(response)) return;
                const data = await response.json();
                if (!response.ok) throw new Error(data.message || 'Could not load this tutor profile.');
                if (!controller.signal.aborted) {
                    setResult({ id, profile: data.profile, listings: data.listings || [] });
                }
            })
            .catch(error => {
                if (!controller.signal.aborted) setResult({ id, error: error.message || 'Could not reach the server.' });
            });

        return () => controller.abort();
    }, [id]);

    const current = result?.id === id ? result : null;
    if (!current || !current.profile) {
        return (
            <div className="tutor-profile">
                <PageHeader title="Tutor Profile" />
                {current
                    ? <PageState kind="error" title="Tutor profile unavailable" description={current.error || 'No tutor profile was returned.'} />
                    : <PageState kind="loading" title="Loading tutor profile…" />}
            </div>
        );
    }

    const { profile, listings } = current;
    const subjects = profile.subjects || [];
    const academicDetails = [
        ['University', profile.university],
        ['Major', profile.major],
        ['Academic year', profile.academicYear],
    ];

    return (
        <div className="tutor-profile">
            <div className="ui-card tutor-identity">
                <TutorAvatar name={profile.name} />
                <div className="tutor-identity-copy">
                    <PageHeader title={profile.name || 'Tutor Profile'} />
                </div>
                <Link className="ui-button" to="/browse-listings">Browse listings to book</Link>
            </div>

            <dl className="tutor-facts ui-panel">
                {/* Render academic details using the labels prepared from the profile data. */}
                {academicDetails.map(([label, value]) => (
                    <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value || 'Not added yet'}</dd>
                    </div>
                ))}
            </dl>

            <div className="tutor-topics">
                <section className="ui-card">
                    <h2>Academic background</h2>
                    <p>{profile.academicBackground || 'No academic background provided yet.'}</p>
                </section>
                <section className="ui-card">
                    <h2>Subject specialties</h2>
                    {subjects.length ? (
                        <ul className="tutor-tags">
                            {subjects.map((subject, index) => <li key={index} className="listing-subject">{subject}</li>)}
                        </ul>
                    ) : <p>No subjects added yet.</p>}
                </section>
            </div>

            <section className="tutor-listings">
                <h2>Active tutoring listings</h2>
                {listings.length ? (
                    <div className="market-grid">
                        {/* Display the active listings returned for this tutor alongside the profile. */}
                        {listings.map(listing => (
                            <article key={listing._id} className="ui-card market-card">
                                <div className="listing-meta">
                                    <span className="listing-subject">{listing.subject}</span>
                                    <ListingMode mode={listing.mode} />
                                    <PriceTag price={listing.price} />
                                </div>
                                <h3>{listing.title}</h3>
                                <p className="listing-description">{listing.description}</p>
                            </article>
                        ))}
                    </div>
                ) : <PageState title="No active listings" description="This tutor has no active listings right now." />}
            </section>

            <TutorReviews key={profile.id} tutorId={profile.id} />
        </div>
    );
}
