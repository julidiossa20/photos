import { useSession } from '../../hooks/useSession';
import { ButtonLink } from '../core/Button';
import styles from './HomePage.module.css';

export function HomePage() {
  const { session } = useSession();
  return (
    <section className={styles.hero}>
      <div>
        <h1>
          Tu espacio
          <br />
          personal.
        </h1>
        <p>
          Accede a tu cuenta y consulta tu perfil desde el navegador o Android.
        </p>
        <div className={styles.actions}>
          {session.state === 'authenticated' ? (
            <ButtonLink to="/dashboard">Ir al panel</ButtonLink>
          ) : (
            <>
              <ButtonLink to="/register">
                Crear cuenta <span aria-hidden="true">→</span>
              </ButtonLink>
              <ButtonLink variant="secondary" to="/login">
                Iniciar sesión
              </ButtonLink>
            </>
          )}
        </div>
      </div>
      <div className={styles['hero-art']} aria-hidden="true">
        <div className={styles['art-ring']} />
        <div className={styles['art-orbit']} />
        <div className={styles['art-core']} />
      </div>
    </section>
  );
}
