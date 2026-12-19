import { useSearchParams } from 'react-router-dom';
import AuthForm from '../components/AuthForm';

// Configure the shared form for returning users and forward successful logins to App.
export default function Login({ onLogin }) {
    const [params] = useSearchParams();

    return (
        <AuthForm
            endpoint="http://localhost:3000/api/auth/login"
            onLogin={onLogin}
            expired={params.get('expired') === 'true'}
        />
    );
}
