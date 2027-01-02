import { useTouchGestures } from '@photos/native/panels';
import type { DocumentItem } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Icon } from '@photos/ui/Icon';
import type { RefObject } from 'react';
import { format } from '../../../documentLabels';
import { TextPreview } from '../../../TextPreview';
import { DocumentImage } from '../../views/DocumentImage';

const zoomSteps = [75, 100, 125, 150, 200];

export function DocumentPreview({
  id,
  item,
  pages,
  page,
  zoom,
  setZoom,
  setPage,
  changePage,
  frame,
  preview,
  busy,
  change,
}: {
  id: string;
  item: DocumentItem;
  pages: number;
  page: number;
  zoom: number;
  setZoom: (value: number) => void;
  setPage: (value: number) => void;
  changePage: (step: number) => void;
  frame: RefObject<HTMLDivElement | null>;
  preview?: { content: string };
  busy: boolean;
  change: (input: unknown) => Promise<void>;
}) {
  useTouchGestures(frame, {
    zoomed: zoom > 100,
    onSwipe: (direction) => {
      if (pages > 0) changePage(direction === 'next' ? 1 : -1);
    },
    onPinch: (direction) => {
      const index = zoomSteps.indexOf(zoom);
      const next =
        zoomSteps[
          Math.max(
            0,
            Math.min(
              zoomSteps.length - 1,
              (index < 0 ? 1 : index) + (direction === 'in' ? 1 : -1),
            ),
          )
        ];
      if (next !== undefined) setZoom(next);
    },
  });
  return (
    <div className="documents-reader-main">
      <div className="documents-page-tools documents-actions">
        {pages > 0 && (
          <>
            <Button
              variant="secondary"
              disabled={page <= 1}
              onClick={() => changePage(-1)}
              aria-label="Página anterior"
            >
              <Icon name="previous" />
            </Button>
            <span aria-live="polite">
              Página {page} de {pages}
            </span>
            <Button
              variant="secondary"
              disabled={page >= pages}
              onClick={() => changePage(1)}
              aria-label="Página siguiente"
            >
              <Icon name="next" />
            </Button>
            <label>
              Zoom{' '}
              <select
                value={zoom}
                onChange={(event) => setZoom(Number(event.currentTarget.value))}
              >
                <option value="75">75 %</option>
                <option value="100">Ajustar al ancho</option>
                <option value="125">125 %</option>
                <option value="150">150 %</option>
                <option value="200">200 %</option>
              </select>
            </label>
            <label>
              Página{' '}
              <input
                type="number"
                min={1}
                max={pages}
                value={page}
                onChange={(event) => {
                  const target = event.currentTarget.valueAsNumber;
                  if (Number.isFinite(target))
                    setPage(Math.max(1, Math.min(pages, Math.trunc(target))));
                }}
                style={{ inlineSize: '6rem' }}
              />
            </label>
            <Button
              variant="secondary"
              onClick={() => {
                void frame.current?.requestFullscreen().catch(() => undefined);
              }}
            >
              Pantalla completa
            </Button>
          </>
        )}
      </div>
      <div className="documents-paper" ref={frame} data-zoomed={zoom > 100}>
        {pages > 0 ? (
          <section
            aria-label="Vista previa del documento"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: The named reader region supports keyboard paging.
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                event.preventDefault();
                changePage(event.key === 'ArrowRight' ? 1 : -1);
              }
            }}
          >
            <DocumentImage
              id={id}
              asset={`pages/${page}`}
              alt={`Página ${page} de ${item.name}`}
              width={`${zoom}%`}
            />
          </section>
        ) : preview ? (
          <TextPreview
            content={preview.content}
            csv={item.mime === 'text/csv'}
          />
        ) : (
          <div className="documents-preview-state">
            <Icon name="archive" />
            <strong>{format(item)}</strong>
            {item.processing === 'failed' ? (
              <p>
                No pudimos preparar la vista previa. El documento está guardado.
              </p>
            ) : item.processing === 'ready' ? (
              <p>Este documento se puede consultar al descargarlo.</p>
            ) : (
              <p>Estamos preparando el documento.</p>
            )}
            {item.processing === 'failed' &&
              item.canOrganize &&
              !item.trashed && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void change({ action: 'retry' })}
                >
                  Reintentar
                </Button>
              )}
          </div>
        )}
      </div>
    </div>
  );
}
