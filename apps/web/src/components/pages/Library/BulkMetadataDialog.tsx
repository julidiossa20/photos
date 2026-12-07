import {
  type MetadataBatch,
  type MetadataBatchResult,
  type MetadataReview,
  metadataBatchLimit,
} from '@photos/shared';
import { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import styles from './LibraryPage.module.css';
import { type MetadataDraft, MetadataEditor } from './MetadataEditor';

type Result = MetadataBatchResult['items'][number];
const resultLabels: Record<Result['status'], string> = {
  applied: 'Actualizados',
  unchanged: 'Sin cambios',
  conflict: 'Cambiaron después de la revisión',
  unavailable: 'Ya no están disponibles',
  no_source: 'Sin fecha original',
  tag_limit: 'Superan el máximo de etiquetas',
  tag_unavailable: 'Alguna etiqueta ya no está disponible',
};

function chunks<T>(items: T[]) {
  const output: T[][] = [];
  for (let start = 0; start < items.length; start += metadataBatchLimit)
    output.push(items.slice(start, start + metadataBatchLimit));
  return output;
}

export function BulkMetadataDialog({
  ids,
  onClose,
  onApplied,
}: {
  ids: string[];
  onClose(): void;
  onApplied(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<MetadataDraft>();
  const [review, setReview] = useState<MetadataReview>();
  const [batches, setBatches] = useState<MetadataBatch[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [started, setStarted] = useState(false);
  const [selected, setSelected] = useState(ids);
  const heading = useRef<HTMLHeadingElement>(null);
  const reviewing = draft !== undefined;
  useEffect(() => {
    if (reviewing) heading.current?.focus();
  }, [reviewing]);

  async function prepare(next: MetadataDraft, targets = selected) {
    setBusy(true);
    setError('');
    try {
      const reviewed: MetadataReview = { targets: [], unavailable: [] };
      for (const group of chunks(targets)) {
        const response = await api.reviewMetadata(group);
        reviewed.targets.push(...response.targets);
        reviewed.unavailable.push(...response.unavailable);
      }
      setReview(reviewed);
      setDraft(next);
      setBatches(
        chunks(reviewed.targets).map((targets) => ({
          operationId: crypto.randomUUID(),
          targets,
          changes: next.changes,
        })),
      );
      setSelected(targets);
      setStarted(false);
      setResults([]);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    setStarted(true);
    setBusy(true);
    setError('');
    let changed = false;
    try {
      for (const [index, batch] of batches.entries()) {
        const response = await api.applyMetadataBatch(batch);
        setResults((previous) => [...previous, ...response.items]);
        setBatches(batches.slice(index + 1));
        changed ||= response.items.some(({ status }) => status === 'applied');
      }
    } catch (failure) {
      setError(`No se pudo completar el envío. ${errorMessage(failure)}`);
    } finally {
      if (changed) onApplied();
      setBusy(false);
    }
  }

  function close() {
    if (!busy) onClose();
  }
  const failed = results
    .filter(
      ({ status }) =>
        status !== 'applied' &&
        status !== 'unchanged' &&
        status !== 'unavailable',
    )
    .map(({ id }) => id);

  return (
    <Dialog title="Editar información de la selección" onClose={close}>
      <p>
        {selected.length}{' '}
        {selected.length === 1
          ? 'archivo seleccionado'
          : 'archivos seleccionados'}
      </p>
      <div hidden={Boolean(draft)} inert={Boolean(draft)}>
        <MetadataEditor
          busy={busy}
          onCancel={close}
          onSubmit={(next) => void prepare(next)}
        />
      </div>
      {draft && review && (
        <>
          <h3 ref={heading} tabIndex={-1}>
            {started ? 'Resultado de la edición' : 'Revisa los cambios'}
          </h3>
          <ul>
            {draft.summary.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p>Los demás campos conservarán sus valores.</p>
          {review.unavailable.length > 0 && (
            <p>
              {review.unavailable.length === 1
                ? '1 archivo ya no está disponible y se omitirá.'
                : `${review.unavailable.length} archivos ya no están disponibles y se omitirán.`}
            </p>
          )}
          {started && (
            <ul aria-live="polite">
              {Object.entries(resultLabels).map(([status, label]) => {
                const count = results.filter(
                  (item) => item.status === status,
                ).length;
                return count ? (
                  <li key={status}>
                    {label} ({count})
                  </li>
                ) : null;
              })}
            </ul>
          )}
          <div className={styles.actions}>
            {!started && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setDraft(undefined)}
              >
                Volver a editar
              </Button>
            )}
            <Button variant="secondary" disabled={busy} onClick={close}>
              {started ? 'Cerrar' : 'Cancelar'}
            </Button>
            {started && !batches.length && failed.length > 0 && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void prepare(draft, failed)}
              >
                Revisar fallidos ({failed.length})
              </Button>
            )}
            {batches.length > 0 && (
              <Button disabled={busy} onClick={() => void apply()}>
                {busy
                  ? 'Aplicando…'
                  : started
                    ? 'Reintentar pendientes'
                    : `Confirmar cambios en ${review.targets.length}`}
              </Button>
            )}
          </div>
        </>
      )}
      {error && <Feedback error>{error}</Feedback>}
    </Dialog>
  );
}
