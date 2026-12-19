import AuthForm from '../components/AuthForm';

// Configure the shared form to ask for a name and create a new account.
export default function Register({ onLogin }) {
    return (
        <AuthForm
            endpoint="http://localhost:3000/api/auth/register"
            onLogin={onLogin}
            registering
        />
    );
}
