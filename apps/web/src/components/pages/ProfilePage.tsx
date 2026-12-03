import { useSession } from '../../hooks/useSession';
import { Panel } from '../core/Panel';
import { AccountSessions } from './AccountSessions';
import styles from './ProfilePage.module.css';

export function ProfilePage() {
  const { session } = useSession();
  if (session.state !== 'authenticated') return null;
  const { name, email, role, createdAt } = session.user;
  return (
    <>
      <Panel>
        <h1>Perfil</h1>
        <dl className={styles.details}>
          <dt>Nombre</dt>
          <dd>{name}</dd>
          <dt>Correo electrónico</dt>
          <dd>{email}</dd>
          <dt>Rol</dt>
          <dd>{role}</dd>
          <dt>Fecha de registro</dt>
          <dd>
            <time dateTime={createdAt}>
              {new Intl.DateTimeFormat('es').format(new Date(createdAt))}
            </time>
          </dd>
        </dl>
      </Panel>
      <AccountSessions key={session.user.id} />
    </>
  );
}
