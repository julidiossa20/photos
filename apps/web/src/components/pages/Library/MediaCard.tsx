import type { MediaItem } from '@photos/shared';
import { Link } from 'react-router-dom';
import styles from './LibraryPage.module.css';
import { MediaImage } from './MediaImage';

export function MediaCard({ item, ids }: { item: MediaItem; ids: string[] }) {
  return (
    <Link className={styles.card} to={`/library/${item.id}`} state={{ ids }}>
      <div className={styles.frame} aria-hidden="true">
        {item.processingStatus === 'ready' ? (
          <MediaImage id={item.id} kind="thumbnail" alt="" lazy />
        ) : (
          <span>{item.kind === 'video' ? 'Vídeo' : 'Foto'}</span>
        )}
      </div>
      <div className={styles.caption}>
        <strong>{item.title ?? item.originalName}</strong>
        {item.processingStatus !== 'ready' && (
          <span>
            {item.processingStatus === 'failed'
              ? 'Vista previa no disponible'
              : 'Procesando vista previa'}
          </span>
        )}
      </div>
    </Link>
  );
}
