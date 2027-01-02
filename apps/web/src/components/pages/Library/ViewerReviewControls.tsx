import type { MediaItem, ReviewState } from '@photos/shared';
import { Link } from 'react-router-dom';
import { Button } from '../../core/Button';
import styles from './MediaViewer.module.css';
import { reviewLabels } from './review-labels';
import type { ReviewNavigation } from './reviewNavigation';

export function ViewerReviewControls({
  media,
  queue,
  processed,
  navigation,
  undo,
  reviewBusy,
  openQueue,
  queueEnd,
  originSearch,
  reviewFile,
  undoReview,
  reviewFeedback,
}: {
  media?: MediaItem;
  queue: boolean;
  processed: number;
  navigation: ReviewNavigation;
  undo?: ReviewNavigation['undo'];
  reviewBusy: boolean;
  openQueue: (entry: ReviewNavigation, index: number) => void;
  queueEnd: boolean;
  originSearch: string;
  reviewFile: (state?: ReviewState) => Promise<void>;
  undoReview: () => Promise<void>;
  reviewFeedback: string;
}) {
  return (
    <section className={styles.reviewBar} aria-label="Revisión del archivo">
      {media?.review && <span>{reviewLabels[media.review.state]}</span>}
      {queue && <span>Decisiones en esta sesión: {processed}</span>}
      {queue && navigation.index > 0 && (
        <Button
          variant="subtle"
          disabled={reviewBusy}
          onClick={() =>
            openQueue({ ...navigation, undo, processed }, navigation.index - 1)
          }
        >
          Anterior
        </Button>
      )}
      {queueEnd ? (
        <>
          <span role="status">
            {navigation.filter
              ? 'No hay más archivos en este filtro.'
              : 'No hay más archivos pendientes.'}
          </span>
          {!navigation.filter && (
            <Link to="/library?review=deferred">Ver omitidos</Link>
          )}
          <Link
            to={originSearch ? `/library${originSearch}` : '/library/organize'}
          >
            {originSearch ? 'Volver a los resultados' : 'Volver a Organizar'}
          </Link>
        </>
      ) : (
        <>
          {media?.review &&
            !media.archived &&
            !media.trashedAt &&
            media.review.state !== 'reviewed' && (
              <Button
                disabled={reviewBusy}
                onClick={() => void reviewFile('reviewed')}
              >
                {queue ? 'Marcar y seguir' : 'Marcar como revisado'}
              </Button>
            )}
          {media?.review &&
            !media.archived &&
            !media.trashedAt &&
            media.review.state === 'pending' && (
              <Button
                variant="secondary"
                disabled={reviewBusy}
                onClick={() => void reviewFile('deferred')}
              >
                Omitir por ahora
              </Button>
            )}
          {!queue && media?.review && media.review.state !== 'pending' && (
            <Button
              variant="secondary"
              disabled={reviewBusy}
              onClick={() => void reviewFile('pending')}
            >
              Volver a pendientes
            </Button>
          )}
          {queue && (
            <Button
              variant="subtle"
              disabled={reviewBusy}
              onClick={() => void reviewFile()}
            >
              Siguiente
            </Button>
          )}
        </>
      )}
      {undo && (
        <Button
          variant="secondary"
          disabled={reviewBusy}
          onClick={() => void undoReview()}
        >
          Deshacer revisión de {undo.name}
        </Button>
      )}
      {reviewFeedback && <span role="status">{reviewFeedback}</span>}
    </section>
  );
}
