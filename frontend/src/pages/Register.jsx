import AuthForm from '../components/AuthForm';

export default function Register({ onLogin }) {
    return (
        <AuthForm
            endpoint="http://localhost:3000/api/auth/register"
            onLogin={onLogin}
            registering
        />
    );
}
