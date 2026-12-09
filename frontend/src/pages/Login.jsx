import { useSearchParams } from 'react-router-dom';
import AuthForm from '../components/AuthForm';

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
