import { useLocation } from 'react-router-dom';
import { AuthForm } from './AuthForm';

export function LoginPage() {
  const { state } = useLocation();
  return <AuthForm registered={state?.registered === true} />;
}
