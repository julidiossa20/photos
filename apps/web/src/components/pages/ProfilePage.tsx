import { useNavigate } from 'react-router-dom';
import { useSession } from '../../hooks/useSession';
import { api } from '../../services/api';
import { Avatar } from '../core/Avatar';
import { PageHeading } from '../core/PageHeading';
import { Panel } from '../core/Panel';
import { AccountSessions } from './AccountSessions';
import { HelpLink } from './Help/HelpLink';
import { useFamilyStatus } from './Library/familyState';
import { PasswordChangeForm } from './PasswordChangeForm';
import styles from './ProfilePage.module.css';

export function ProfilePage() {
  const { session, clear } = useSession();
  const navigate = useNavigate();
  const represented = useFamilyStatus()?.represented;
  if (session.state !== 'authenticated') return null;
  const { name, email, createdAt } = represented ?? session.user;
  const role = represented ? 'USER' : session.user.role;
  return (
    <div className={styles.profile}>
      <PageHeading
        title="Perfil"
        actions={
          <HelpLink
            article="account"
            section="perfil-contraseña-y-sesiones"
            topic="cuenta y sesiones"
          />
        }
      />
      <Panel>
        <div className={styles.identity}>
          <Avatar name={name} />
          <div>
            <h2>{name}</h2>
            <p>{email}</p>
          </div>
        </div>
        <dl className={styles.details}>
          <div>
            <dt>Rol</dt>
            <dd>
              {role === 'ADMIN' ? 'Administrador' : 'Miembro de la familia'}
            </dd>
          </div>
          <div>
            <dt>Fecha de registro</dt>
            <dd>
              <time dateTime={createdAt}>
                {new Intl.DateTimeFormat('es', { dateStyle: 'long' }).format(
                  new Date(createdAt),
                )}
              </time>
            </dd>
          </div>
        </dl>
      </Panel>
      {!represented && (
        <>
          <div id="sessions">
            <AccountSessions key={session.user.id} />
          </div>
          <Panel>
            <h2>Cambiar mi contraseña</h2>
            {role === 'ADMIN' ? (
              <p className={styles.description}>
                Actualiza la contraseña en el archivo de entorno del servidor,
                reinicia el servicio y confírmala en Crear cuenta con tu mismo
                correo.
              </p>
            ) : (
              <PasswordChangeForm
                minimum={session.user.administratorPasswordRequired ? 12 : 4}
                onChange={api.changePassword}
                onSuccess={() => {
                  clear();
                  navigate('/login', { replace: true });
                }}
              />
            )}
          </Panel>
          <div id="family-accounts"></div>
        </>
      )}
    </div>
  );
}
