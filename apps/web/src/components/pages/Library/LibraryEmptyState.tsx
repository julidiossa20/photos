import type { MediaTimelineScope, MediaView } from '@photos/shared';
import { Button, ButtonLink } from '../../core/Button';
import { Icon } from '../../core/Icon';
import styles from './LibraryPage.module.css';

export function LibraryEmptyState({
  view,
  searching,
  message,
  clearFilters,
  organizing,
  albumId,
  period,
}: {
  view: MediaView;
  searching: boolean;
  message: readonly [string, string?];
  clearFilters: () => void;
  organizing: boolean;
  albumId?: string;
  period?: MediaTimelineScope;
}) {
  return (
    <section className={styles.empty}>
      <Icon
        name={
          view === 'trash'
            ? 'trash'
            : view === 'favorites'
              ? 'favorite'
              : searching
                ? 'search'
                : 'photos'
        }
      />
      <h2>{message[0]}</h2>
      {message[1] && <p>{message[1]}</p>}
      {searching ? (
        <Button variant="secondary" onClick={clearFilters}>
          Limpiar filtros
        </Button>
      ) : !organizing &&
        !albumId &&
        view === 'library' &&
        (!period || period === 'all') ? (
        <ButtonLink to="/library/manage#upload">Subir fotografías</ButtonLink>
      ) : (
        view === 'favorites' && (
          <ButtonLink to="/library" variant="secondary">
            Ver fotografías
          </ButtonLink>
        )
      )}
    </section>
  );
}
