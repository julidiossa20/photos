import { useNavigate } from 'react-router-dom';
import { useSession } from '../../hooks/useSession';
import { api } from '../../services/api';
import { Panel } from '../core/Panel';
import { AccountSessions } from './AccountSessions';
import { FamilyAccounts } from './FamilyAccounts';
import { PasswordChangeForm } from './PasswordChangeForm';
import styles from './ProfilePage.module.css';

export function ProfilePage() {
  const { session, clear } = useSession();
  const navigate = useNavigate();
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
      <div id="sessions">
        <AccountSessions key={session.user.id} />
      </div>
      <Panel>
        <h2>Cambiar mi contraseña</h2>
        {role === 'ADMIN' ? (
          <p>
            Actualiza la contraseña en el archivo de entorno del servidor,
            reinicia el servicio y confírmala en Crear cuenta con tu mismo
            correo.
          </p>
        ) : (
          <PasswordChangeForm
            onChange={api.changePassword}
            onSuccess={() => {
              clear();
              navigate('/login', { replace: true });
            }}
          />
        )}
      </Panel>
      {role === 'ADMIN' && (
        <div id="family-accounts">
          <FamilyAccounts />
        </div>
      )}
    </>
  );
}
