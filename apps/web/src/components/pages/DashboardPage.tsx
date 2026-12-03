import { useSession } from '../../hooks/useSession';
import { ButtonLink } from '../core/Button';
import { PageHeading } from '../core/PageHeading';
import { Panel } from '../core/Panel';

export function DashboardPage() {
  const { session } = useSession();
  if (session.state !== 'authenticated') return null;
  return (
    <Panel>
      <PageHeading
        title={`Hola, ${session.user.name}`}
        actions={
          <>
            <ButtonLink to="/library">Abrir biblioteca</ButtonLink>
            <ButtonLink variant="secondary" to="/profile">
              Ver perfil
            </ButtonLink>
          </>
        }
      />
    </Panel>
  );
}
