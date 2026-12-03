import { useContext } from 'react';
import { SessionContext } from '../store/session-context';

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error('Falta el proveedor de sesión');
  return value;
}
