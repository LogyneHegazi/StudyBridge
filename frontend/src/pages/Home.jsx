import { Link } from 'react-router-dom';
import { navigationGroups } from '../components/layout/navigation';
import Icon from '../components/ui/Icon';
import './Home.css';

const benefits = [
    ['search', 'Discover tutors by subject', 'Search listings for help in the subject you’re studying.'],
    ['calendar', 'Book tutoring sessions', 'Choose an available time and send a request to your tutor.'],
    ['brand', 'Share academic knowledge', 'Create a listing for a subject you’re confident teaching.'],
    ['inbox', 'Stay in touch', 'Use session chat to coordinate with your tutor or student.'],
    ['list', 'Manage your sessions', 'Track requests and manage your tutoring schedule from one place.'],
    ['star', 'Leave a review', 'Share feedback about your tutor after a completed session.'],
];

const steps = [
    ['Find a tutor', 'Browse by subject and look through tutor profiles and listings.'],
    ['Request a suitable session', 'Select an available time and add a message about what you’d like to work on.'],
    ['Connect and learn', 'Once your request is accepted, use session chat to coordinate with your tutor.'],
];

const shortcutDescriptions = {
    '/browse-listings': 'Find a tutor by subject and availability.',
    '/my-sessions': 'Check requests and manage your scheduled sessions.',
    '/my-reviews': 'View and manage the reviews you’ve written.',
    '/create-listing': 'Offer tutoring and set your available times.',
    '/my-listings': 'Update your tutoring offers and availability.',
    '/incoming-requests': 'Review session requests from students.',
    '/profile': 'Update your academic background and subjects.',
    '/notifications': 'Catch up on booking updates and reminders.',
};

// Draw the home page artwork without fetching any account or booking data.
function StudyIllustration() {
    return (
        <div className="home-illustration" aria-hidden="true">
            <svg viewBox="0 0 540 420" fill="none" focusable="false">
                <defs>
                    <pattern id="study-dot-grid" width="20" height="20" patternUnits="userSpaceOnUse">
                        <circle cx="2" cy="2" r="1.2" fill="#5145A5" opacity=".18" />
                    </pattern>
                </defs>
                <rect width="540" height="420" fill="url(#study-dot-grid)" />
                <circle cx="270" cy="222" r="143" fill="#E2DBFA" />
                <circle cx="270" cy="222" r="121" stroke="#A89AE8" strokeDasharray="4 8" />
                <path d="M70 245C89 118 209 70 270 110s96 163 202 105" stroke="#AA9BEB" strokeWidth="2" strokeDasharray="6 9" />
                <ellipse cx="272" cy="328" rx="154" ry="18" fill="#302D50" opacity=".09" />
                <path d="M109 204 258 222l12 24 12-24 149-18v102c-62-14-111-6-149 18h-24c-38-24-87-32-149-18z" fill="#5145A5" />
                <path d="M122 188c59-13 108-6 148 23v101c-40-27-89-34-148-21z" fill="#FFF" />
                <path d="M418 188c-59-13-108-6-148 23v101c40-27 89-34 148-21z" fill="#F9F7FF" />
                <path d="M148 218c36-4 66 1 96 13m-96 9c36-4 66 1 96 13m-96 9c36-4 66 1 96 13m52-44c30-12 60-17 96-13m-96 35c30-12 60-17 96-13m-96 35c30-12 60-17 96-13" stroke="#B3A9DD" strokeWidth="3" strokeLinecap="round" />
                <path d="m270 79 93 39-93 39-93-39z" fill="#302D50" />
                <path d="M216 136v27c31 20 77 20 108 0v-27l-54 22z" fill="#5145A5" />
                <path d="m270 119 67 18v40" stroke="#C7BAFF" strokeWidth="3" strokeLinecap="round" />
                <circle cx="337" cy="180" r="5" fill="#8B7CF6" />
                <rect x="58" y="137" width="57" height="52" rx="15" fill="#fff" />
                <path d="M75 163h23m-11-11v22" stroke="#5145A5" strokeWidth="3" strokeLinecap="round" />
                <rect x="421" y="110" width="61" height="56" rx="16" fill="#5145A5" />
                <path d="M436 134h30m-30 9h19" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
                <path d="M454 249v20m-10-10h20M148 92v18m-9-9h18" stroke="#5145A5" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
        </div>
    );
}

// Explain the service to visitors and provide entry points for signing in or creating an account.
function PublicHome() {
    return (
        <div className="home-landing">
            <section className="home-hero" aria-labelledby="home-headline">
                <div className="home-hero-copy">
                    <h1 id="project-name">Study Bridge</h1>
                    <h2 id="home-headline">Learn together.<br /><span>Grow together.</span></h2>
                    <p>Find peer tutoring at university or share what you know. Study Bridge helps students connect, arrange sessions, and learn from each other.</p>
                    <div className="ui-actions">
                        <Link className="ui-button" to="/register">Find a Tutor</Link>
                        <Link className="ui-button ui-button--outline" to="/register">Become a Tutor</Link>
                    </div>
                    <p className="home-hero-note">Create an account to get started. Already registered? <Link to="/login">Log in</Link>.</p>
                </div>
                <StudyIllustration />
            </section>

            <section className="home-section" aria-labelledby="benefits-title">
                <h2 id="benefits-title">Built for learning and teaching</h2>
                <div className="home-feature-grid">
                    {/* Build each feature card from its icon, heading and explanation. */}
                    {benefits.map(([icon, title, description]) => (
                        <article className="ui-card home-feature" key={title}>
                            <span className="home-icon-tile"><Icon name={icon} /></span>
                            <h3>{title}</h3>
                            <p>{description}</p>
                        </article>
                    ))}
                </div>
            </section>

            <section className="home-section home-journey" aria-labelledby="journey-title">
                <h2 id="journey-title">How it works</h2>
                <ol className="home-steps">
                    {/* Use the order of the steps to explain the student journey. */}
                    {steps.map(([title, description]) => (
                        <li key={title}>
                            <h3>{title}</h3>
                            <p>{description}</p>
                        </li>
                    ))}
                </ol>
                <aside className="home-tutor-note">
                    <Icon name="brand" />
                    <div>
                        <h3>Want to teach?</h3>
                        <p>Create a listing with the subjects you teach and the times you’re available. Review incoming requests and use session chat to coordinate with students.</p>
                    </div>
                </aside>
            </section>

            <section className="home-join" aria-labelledby="join-title">
                <div>
                    <h2 id="join-title">Join Study Bridge</h2>
                    <p>Get help with a course or offer tutoring in a subject you know well.</p>
                </div>
                <Link className="ui-button" to="/register">Create an Account</Link>
            </section>

            <footer className="home-footer">
                <Link className="shell-brand" to="/">
                    <span className="shell-brand-mark"><Icon name="brand" /></span>
                    Study Bridge
                </Link>
                <nav aria-label="Footer navigation">
                    <Link to="/">Home</Link>
                    <Link to="/login">Log in</Link>
                    <Link to="/register">Register</Link>
                </nav>
            </footer>
        </div>
    );
}

// Use the signed-in user's name and shared navigation links to build the dashboard.
function Overview({ user }) {
    return (
        <div className="home-overview">
            <section className="overview-welcome" aria-labelledby="overview-welcome-title">
                <div>
                    <h1 id="project-name">Study Bridge</h1>
                    <h2 id="overview-welcome-title">Welcome, {user.name}</h2>
                    <p>Find tutoring, manage your sessions, or share your expertise from your learning and teaching workspace.</p>
                </div>
                <span className="overview-welcome-icon"><Icon name="brand" /></span>
            </section>
            {/* Share the sidebar destinations so dashboard links lead to the same pages. */}
            {navigationGroups.map(({ label, links }) => (
                <section className="overview-group" key={label} aria-label={label}>
                    <h2>{label}</h2>
                    <ul className="overview-links">
                        {/* Skip the home link because the user is already on the overview. */}
                        {links.filter(({ to }) => to !== '/').map(({ to, label, icon }) => (
                            <li key={to}>
                                <Link to={to} className="ui-card overview-shortcut">
                                    <span className="home-icon-tile"><Icon name={icon} /></span>
                                    <span className="overview-shortcut-copy">
                                        <strong>{label}</strong>
                                        <span>{shortcutDescriptions[to]}</span>
                                    </span>
                                    <span className="overview-arrow" aria-hidden="true">→</span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
        </div>
    );
}

// Choose the welcome screen or dashboard from the user prop provided by App.
export default function Home({ user }) {
    return user ? <Overview user={user} /> : <PublicHome />;
}
