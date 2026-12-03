import { useSession } from '../../hooks/useSession';
import { ButtonLink } from '../core/Button';
import { Panel } from '../core/Panel';

export function DashboardPage() {
  const { session } = useSession();
  if (session.state !== 'authenticated') return null;
  return (
    <Panel>
      <h1>Hola, {session.user.name}</h1>
      <p>Consulta la información asociada a tu cuenta.</p>
      <ButtonLink to="/profile">Ver perfil →</ButtonLink>
    </Panel>
  );
}
