import { Button, ButtonLink } from './Button';
import { Icon } from './Icon';
import styles from './RepresentationBanner.module.css';

export function RepresentationBanner({
  name,
  leave,
}: {
  name: string;
  leave?: () => void;
}) {
  return (
    <aside className={styles.banner} aria-label="Representación activa">
      <Icon name="person" />
      <p>
        Estás usando el espacio de <strong>{name}</strong>.
      </p>
      {leave ? (
        <Button variant="subtle" onClick={leave}>
          Volver a mi cuenta
        </Button>
      ) : (
        <ButtonLink
          variant="subtle"
          to="/auth/?view=representation"
          reloadDocument
        >
          Gestionar representación
        </ButtonLink>
      )}
    </aside>
  );
}
