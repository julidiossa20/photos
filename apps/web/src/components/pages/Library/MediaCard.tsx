import type { MediaItem } from '@photos/shared';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Icon } from '../../core/Icon';
import styles from './MediaGrid.module.css';
import { MediaImage } from './MediaImage';

function duration(seconds: number) {
  const value = Math.max(0, Math.floor(seconds));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

export function MediaCard({
  item,
  ids,
  selecting = false,
  checked = false,
  disabled = false,
  onSelect,
}: {
  item: MediaItem;
  ids: string[];
  selecting?: boolean;
  checked?: boolean;
  disabled?: boolean;
  onSelect?(range: boolean): void;
}) {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const destination = `/library/${item.id}`;
  const title = item.title ?? item.originalName;
  const content = (
    <>
      {item.processingStatus === 'ready' ? (
        <MediaImage id={item.id} kind="thumbnail" alt="" lazy />
      ) : (
        <>
          <Icon name={item.kind === 'video' ? 'play' : 'photos'} />
          <span>
            {item.processingStatus === 'failed'
              ? 'Vista previa no disponible'
              : 'Procesando'}
          </span>
        </>
      )}
      {item.kind === 'video' && (
        <span className={styles.badge} aria-hidden="true">
          <Icon name="play" />
          {item.durationSeconds !== null && duration(item.durationSeconds)}
        </span>
      )}
      {item.favorite && (
        <span className={styles.favorite} aria-hidden="true">
          <Icon name="favorite" />
        </span>
      )}
    </>
  );
  return selecting ? (
    <button
      className={styles.cover}
      type="button"
      aria-pressed={checked}
      aria-label={`Seleccionar ${title}`}
      onClick={(event) => onSelect?.(event.shiftKey)}
      disabled={disabled}
    >
      {content}
      <span className={styles.check} aria-hidden="true">
        {checked && <Icon name="check" />}
      </span>
    </button>
  ) : (
    <Link
      className={styles.cover}
      id={`media-tile-${item.id}`}
      aria-label={title}
      to={destination}
      state={{ ids, search }}
      onClick={(event) => {
        if (
          event.button !== 0 ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey
        )
          return;
        event.preventDefault();
        const scroll = window.scrollY;
        navigate(
          { pathname, search, hash },
          {
            replace: true,
            state: {
              ...state,
              restoreId: item.id,
              scroll,
              restoreDepth: ids.length,
              restoreNeighbor:
                ids[ids.indexOf(item.id) + 1] ?? ids[ids.indexOf(item.id) - 1],
            },
          },
        );
        navigate(destination, {
          state: { ids, search, scroll, returnId: item.id, galleryEntry: true },
        });
      }}
    >
      {content}
    </Link>
  );
}
