import { ApiError } from '@photos/api-client';
import {
  type MetadataBatch,
  type MetadataBatchResult,
  metadataBatchLimit,
} from '@photos/shared';
import { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import styles from './LibraryPage.module.css';
import { type MetadataDraft, MetadataEditor } from './MetadataEditor';
import {
  rememberDestinations,
  useDestinationAccount,
} from './recentDestinations';

type Result = MetadataBatchResult['items'][number];
const resultLabels: Record<Result['status'], string> = {
  applied: 'Actualizados',
  unchanged: 'Sin cambios',
  conflict: 'Cambiaron después de la revisión',
  unavailable: 'Ya no están disponibles',
  no_source: 'Sin fecha original',
  tag_limit: 'Superan el máximo de etiquetas',
  tag_unavailable: 'Alguna etiqueta ya no está disponible',
  tag_changed: 'Alguna etiqueta cambió de nombre',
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
  tagsOnly,
}: {
  ids: string[];
  onClose(): void;
  onApplied(ids: string[]): void;
  tagsOnly?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<MetadataDraft>();
  const [review, setReview] = useState<{
    count: number;
    unavailable: number;
  }>();
  const [batches, setBatches] = useState<MetadataBatch[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [started, setStarted] = useState(false);
  const [expired, setExpired] = useState(false);
  const [editorVersion, setEditorVersion] = useState(0);
  const [selected, setSelected] = useState(ids);
  const heading = useRef<HTMLHeadingElement>(null);
  const stop = useRef(false);
  const account = useDestinationAccount();
  const reviewing = draft !== undefined;
  useEffect(() => {
    if (reviewing) heading.current?.focus();
  }, [reviewing]);

  async function prepare(next: MetadataDraft, targets = selected) {
    setBusy(true);
    setError('');
    try {
      let count = 0;
      const unavailable = new Set<string>();
      const reviewed: MetadataBatch[] = [];
      for (const group of chunks(targets)) {
        const response = await api.reviewMetadata(group);
        count += response.targets.length;
        for (const id of response.unavailable) unavailable.add(id);
        if (response.targets.length)
          reviewed.push({
            operationId: response.operationId,
            targets: response.targets,
            changes: next.changes,
          });
      }
      setReview({ count, unavailable: unavailable.size });
      setDraft(next);
      setBatches(reviewed);
      setExpired(false);
      setSelected(targets);
      setStarted(false);
      if (unavailable.size)
        setResults((previous) =>
          previous.map((item) =>
            unavailable.has(item.id)
              ? { ...item, status: 'unavailable' }
              : item,
          ),
        );
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    stop.current = false;
    setStarted(true);
    setBusy(true);
    setError('');
    const changed: string[] = [];
    try {
      for (const [index, batch] of batches.entries()) {
        if (stop.current) break;
        const response = await api.applyMetadataBatch(batch);
        setResults((previous) => {
          const byId = new Map(previous.map((item) => [item.id, item]));
          for (const item of response.items) byId.set(item.id, item);
          return Array.from(byId.values());
        });
        setBatches(batches.slice(index + 1));
        for (const { id, status } of response.items)
          if (status === 'applied') changed.push(id);
      }
    } catch (failure) {
      setExpired(
        failure instanceof ApiError &&
          failure.code === 'METADATA_BATCH_EXPIRED',
      );
      setError(`No se pudo completar el envío. ${errorMessage(failure)}`);
    } finally {
      if (changed.length) {
        rememberDestinations(account, 'tags', draft?.usedTags ?? []);
        onApplied(changed);
      }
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
  const staleTags = results.some(
    ({ status }) => status === 'tag_changed' || status === 'tag_unavailable',
  );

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
          key={editorVersion}
          busy={busy}
          tagsOnly={tagsOnly}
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
          {review.unavailable > 0 && (
            <p>
              {review.unavailable === 1
                ? '1 archivo ya no está disponible y se omitirá.'
                : `${review.unavailable} archivos ya no están disponibles y se omitirán.`}
            </p>
          )}
        </>
      )}
      {results.length > 0 && (
        <ul aria-live="polite" aria-label="Resultados acumulados">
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
      {draft && review && (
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
              onClick={() => {
                if (!staleTags) {
                  void prepare(draft, failed);
                  return;
                }
                setSelected(failed);
                setDraft(undefined);
                setEditorVersion(editorVersion + 1);
                setError(
                  'Revisa los campos y elige las etiquetas disponibles para los archivos que faltan.',
                );
              }}
            >
              Revisar fallidos ({failed.length})
            </Button>
          )}
          {batches.length > 0 && expired && (
            <Button
              disabled={busy}
              onClick={() =>
                void prepare(
                  draft,
                  batches.flatMap((batch) => batch.targets.map(({ id }) => id)),
                )
              }
            >
              Volver a revisar pendientes
            </Button>
          )}
          {batches.length > 0 && !expired && (
            <Button disabled={busy} onClick={() => void apply()}>
              {busy
                ? 'Aplicando…'
                : started
                  ? 'Reintentar pendientes'
                  : `Confirmar cambios en ${review.count}`}
            </Button>
          )}
          {busy && started && batches.length > 1 && (
            <Button
              variant="secondary"
              onClick={() => {
                stop.current = true;
              }}
            >
              Detener después de este lote
            </Button>
          )}
        </div>
      )}
      {error && <Feedback error>{error}</Feedback>}
    </Dialog>
  );
}
