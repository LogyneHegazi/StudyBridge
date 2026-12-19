import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Alert from './ui/Alert';
import FormField from './ui/FormField';
import Icon from './ui/Icon';
import '../pages/Auth.css';

// Share one form between login and registration. The parent supplies the endpoint and success callback.
export default function AuthForm({ endpoint, onLogin, registering = false, expired = false }) {
    const navigate = useNavigate();
    // A ref blocks a second submission immediately, even before React redraws the disabled button.
    const submitting = useRef(false);
    // Track progress, submission errors and password visibility independently of the input text.
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const [passwordVisible, setPasswordVisible] = useState(false);
    const submitLabel = registering ? 'Create Account' : 'Log in';
    const pendingLabel = registering ? 'Creating account…' : 'Logging in…';

    // Read the form, send JSON to the chosen auth endpoint and pass a successful login back to App.
    async function handleSubmit(event) {
        event.preventDefault();
        if (submitting.current) return;

        const fields = new FormData(event.currentTarget);
        submitting.current = true;
        setPending(true);
        setError('');
        try {
            // Send the form as JSON. The parent selects the login or registration controller through the endpoint.
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(Object.fromEntries(fields)),
            });
            // HTTP errors still return a response. Read its message before deciding whether to call onLogin.
            const data = await response.json();
            if (!response.ok) {
                setError(data.message || (registering ? 'Could not create your account.' : 'Could not log in.'));
                return;
            }
            onLogin(data.user, data.token);
            navigate('/');
        } catch {
            setError('Could not reach the server');
        } finally {
            submitting.current = false;
            setPending(false);
        }
    }

    return (
        <div className="auth-layout">
            <section className="auth-content" aria-labelledby="auth-heading">
                <Link to="/" className="auth-brand">
                    <span className="shell-brand-mark"><Icon name="brand" /></span> Study Bridge
                </Link>
                <h1 id="auth-heading">{registering ? 'Create an account' : 'Welcome back'}</h1>
                <p className="auth-intro">{registering
                    ? 'Join your peers to find tutoring or share a subject you know well.'
                    : 'Log in to find tutors, manage sessions, or help other students learn.'}</p>
                {expired && <Alert tone="warning">Your session has expired. Please log in again.</Alert>}
                {error && <Alert tone="error">{error}</Alert>}
                <form className="auth-form" onSubmit={handleSubmit} aria-busy={pending}>
                    {/* Only new accounts need a full name. Returning users authenticate with email and password. */}
                    {registering && (
                        <FormField label="Full name">
                            <input name="name" autoComplete="name" required />
                        </FormField>
                    )}
                    <FormField label="Email">
                        <input type="email" name="email" autoComplete="email" required />
                    </FormField>
                    <div className="auth-password">
                        <FormField label="Password" help={registering ? 'Use at least 6 characters.' : undefined}>
                            <input
                                id="auth-password"
                                type={passwordVisible ? 'text' : 'password'}
                                name="password"
                                autoComplete={registering ? 'new-password' : 'current-password'}
                                minLength={registering ? 6 : undefined}
                                required
                            />
                        </FormField>
                        <button type="button" className="auth-password-toggle" aria-controls="auth-password"
                            aria-label={passwordVisible ? 'Hide password' : 'Show password'}
                            onClick={() => setPasswordVisible(visible => !visible)}>
                            {passwordVisible ? 'Hide' : 'Show'}
                        </button>
                    </div>
                    <button type="submit" className="ui-button" disabled={pending}>
                        {pending ? pendingLabel : submitLabel}
                    </button>
                </form>
                <span className="visually-hidden" role="status">{pending ? pendingLabel : ''}</span>
                <p className="auth-alternate">{registering
                    ? <>Already have an account? <Link to="/login">Log in</Link></>
                    : <>New to Study Bridge? <Link to="/register">Register</Link></>}</p>
            </section>

            <div className="auth-visual" aria-hidden="true">
                <div className="auth-art">
                    <span className="auth-art-orbit auth-art-orbit--outer" />
                    <span className="auth-art-orbit auth-art-orbit--inner" />
                    <span className="auth-art-book"><Icon name="brand" /></span>
                    <span className="auth-art-chip auth-art-chip--star"><Icon name="star" /></span>
                    <span className="auth-art-chip auth-art-chip--calendar"><Icon name="calendar" /></span>
                </div>
                <p className="auth-visual-title">Learn together.<br />Grow together.</p>
            </div>
        </div>
    );
}
