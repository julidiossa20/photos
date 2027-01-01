import {
  applicationDetails,
  type FamilyStatus,
  type UserProfile,
} from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { Icon, type IconName } from '@photos/ui/Icon';
import { Link } from 'react-router-dom';

function PortalResource({
  icon,
  title,
  description,
  to,
}: {
  icon: IconName;
  title: string;
  description: string;
  to: string;
}) {
  return (
    <Link className="auth-help-card" to={to}>
      <Icon name={icon} />
      <span>
        <strong>{title}</strong>
        <small>{description}</small>
      </span>
      <Icon name="next" />
    </Link>
  );
}

export function ApplicationPortal({
  user,
  family,
  toggleAdmin,
  chooseAccount,
}: {
  user: UserProfile;
  family?: FamilyStatus;
  toggleAdmin: () => void;
  chooseAccount: () => void;
}) {
  return (
    <>
      <div className="auth-row auth-title">
        <div>
          <p>
            {new Intl.DateTimeFormat('es', {
              dateStyle: 'full',
            }).format(new Date())}
          </p>
          <h1>
            Hola,{' '}
            {(family?.represented?.name ?? user.name).trim().split(/\s+/)[0]}
          </h1>
        </div>
        {family?.canSwitch && !family.represented && (
          <div className="auth-row">
            <Button variant="secondary" onClick={toggleAdmin}>
              {family.admin ? 'Mi perfil' : 'Modo Administrador'}
            </Button>
            <Button variant="secondary" onClick={chooseAccount}>
              Representar
            </Button>
          </div>
        )}
      </div>
      <h2>Aplicaciones</h2>
      <div className="auth-apps">
        {family?.applications?.map((application) => {
          const { label, href, description } = applicationDetails[application];
          return (
            <a
              key={application}
              href={href}
              className="auth-application"
              data-application={application}
            >
              <img
                alt=""
                src={`${import.meta.env.BASE_URL}covers/${application}.jpg`}
              />
              <div className="auth-application-caption">
                <Icon
                  name={
                    application === 'photos'
                      ? 'photos'
                      : application === 'home'
                        ? 'home'
                        : 'folder'
                  }
                />
                <strong>{label}</strong>
                <span>{description}</span>
                <span className="auth-application-open">
                  Abrir <Icon name="next" />
                </span>
              </div>
            </a>
          );
        })}
      </div>
      {family?.applications?.length === 0 &&
        (family.canSwitch && !family.admin && !family.represented ? (
          <Feedback>
            En tu perfil personal aún no tienes aplicaciones asignadas. Activa
            el modo Administrador para abrirlas todas, o asígnate acceso desde
            el Centro de control.{' '}
            <Button variant="secondary" onClick={toggleAdmin}>
              Activar modo Administrador
            </Button>
          </Feedback>
        ) : (
          <Feedback>
            Tu cuenta todavía no tiene aplicaciones asignadas.
          </Feedback>
        ))}
      <section className="auth-resources" aria-labelledby="auth-resources">
        <h2 id="auth-resources">Cuenta y recursos</h2>
        <div>
          {family?.admin && (
            <>
              <PortalResource
                icon="settings"
                title="Centro de control"
                description="Usuarios, roles y permisos"
                to="/?view=control"
              />
              <PortalResource
                icon="archive"
                title="Almacenamiento"
                description="Inventario y conservación"
                to="/?view=storage"
              />
            </>
          )}
          {!family?.represented && (
            <PortalResource
              icon="person"
              title="Mi cuenta"
              description="Perfil, seguridad y sesiones"
              to="/?view=profile"
            />
          )}
          <PortalResource
            icon="help"
            title="Centro de ayuda"
            description="Guías para las cuatro aplicaciones"
            to="/help?section=account"
          />
        </div>
      </section>
    </>
  );
}
