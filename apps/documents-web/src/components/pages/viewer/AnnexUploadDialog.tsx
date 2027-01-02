import { ApiError } from '@photos/api-client';
import {
  annexKinds,
  type DocumentAnnexKind,
  type DocumentItem,
} from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { Icon } from '@photos/ui/Icon';
import { InputField } from '@photos/ui/InputField';
import { ProgressBar } from '@photos/ui/ProgressBar';
import { SelectField } from '@photos/ui/SelectField';
import { useEffect, useRef, useState } from 'react';
import { api, message } from '../../../api';
import { sizeLabel } from '../../../documentLabels';

type Entry = {
  key: string;
  file: File;
  uploadId: string;
  name: string;
  loaded: number;
  status: 'ready' | 'uploading' | 'done' | 'pending' | 'failed';
  error?: string;
};

const stem = (name: string) => name.replace(/\.[^.]+$/, '') || name;
const retryable = (entry: Entry) =>
  entry.status === 'ready' || entry.status === 'failed';

/** Adds complementary files to a main document with per-file progress and retry. */
export function AnnexUploadDialog({
  parent,
  onClose,
  onUploaded,
}: {
  parent: DocumentItem;
  onClose: () => void;
  onUploaded: () => void;
}) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [kind, setKind] = useState<DocumentAnnexKind>('payment_receipt');
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef<AbortController>(undefined);
  useEffect(() => () => active.current?.abort(), []);
  const update = (key: string, patch: Partial<Entry>) =>
    setEntries((current) =>
      current.map((entry) =>
        entry.key === key ? { ...entry, ...patch } : entry,
      ),
    );
  function choose(files: FileList | null) {
    if (!files?.length) return;
    setError('');
    setEntries((current) => [
      ...current,
      ...Array.from(files).map((file) => ({
        key: crypto.randomUUID(),
        file,
        uploadId: crypto.randomUUID(),
        name: stem(file.name).slice(0, 255),
        loaded: 0,
        status: 'ready' as const,
      })),
    ]);
  }
  async function upload() {
    const queue = entries.filter(retryable);
    if (busy || !queue.length) return;
    if (queue.some((entry) => !entry.name.trim())) {
      setError('Escribe un nombre para cada anexo.');
      return;
    }
    setBusy(true);
    setError('');
    const controller = new AbortController();
    active.current = controller;
    let added = false;
    for (const entry of queue) {
      if (controller.signal.aborted) break;
      update(entry.key, { status: 'uploading', loaded: 0, error: '' });
      const query = new URLSearchParams({
        folder: parent.folderId,
        mode: 'folder',
        annexOf: parent.id,
        annexKind: kind,
        displayName: entry.name.trim(),
        ...(kind === 'other' && label.trim()
          ? { annexLabel: label.trim() }
          : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      try {
        const result = await api.documentUpload<{ pending?: boolean }>(
          query,
          entry.file,
          entry.uploadId,
          controller.signal,
          (loaded) => update(entry.key, { loaded }),
        );
        added = true;
        update(entry.key, {
          status: result?.pending ? 'pending' : 'done',
          loaded: entry.file.size,
        });
      } catch (failure) {
        if (controller.signal.aborted) {
          update(entry.key, { status: 'ready', loaded: 0 });
          break;
        }
        update(entry.key, {
          status: 'failed',
          // A conflict means the upload id was already used with other bytes.
          ...(failure instanceof ApiError &&
          failure.code === 'DOCUMENT_UPLOAD_CONFLICT'
            ? { uploadId: crypto.randomUUID() }
            : {}),
          error: message(failure),
        });
      }
    }
    active.current = undefined;
    setBusy(false);
    if (added) onUploaded();
  }
  const waiting = entries.filter(retryable).length;
  const finished =
    entries.length > 0 &&
    entries.every(
      (entry) => entry.status === 'done' || entry.status === 'pending',
    );
  return (
    <Dialog
      title="Añadir documento anexo"
      confirmUnsaved={!finished && entries.length > 0}
      onClose={() => {
        active.current?.abort();
        onClose();
      }}
    >
      <div className="documents-form annex-upload">
        <p className="annex-upload-parent">
          Documento principal: <strong>{parent.name}</strong>
        </p>
        <label className="annex-picker">
          <Icon name="upload" />
          <strong>Seleccionar archivos</strong>
          <small>PDF, imágenes y documentos compatibles.</small>
          <input
            type="file"
            multiple
            disabled={busy}
            onChange={(event) => {
              choose(event.currentTarget.files);
              event.currentTarget.value = '';
            }}
          />
        </label>
        {entries.length > 0 && (
          <ol className="annex-upload-list">
            {entries.map((entry) => (
              <li key={entry.key} data-status={entry.status}>
                <p className="annex-upload-file">
                  <span title={entry.file.name}>{entry.file.name}</span>
                  <small>{sizeLabel(entry.file.size)}</small>
                </p>
                <InputField
                  name={`annex-name-${entry.key}`}
                  label="Nombre visible"
                  required
                  maxLength={255}
                  disabled={busy || !retryable(entry)}
                  value={entry.name}
                  onChange={(event) =>
                    update(entry.key, { name: event.target.value })
                  }
                />
                {entry.status === 'uploading' && (
                  <ProgressBar
                    label={`Subiendo ${entry.name}`}
                    value={entry.loaded}
                    max={entry.file.size || 1}
                  />
                )}
                {entry.status === 'done' && <p role="status">Anexo añadido.</p>}
                {entry.status === 'pending' && (
                  <p role="status">
                    Enviado para revisión. Aparecerá cuando una persona
                    administradora lo apruebe.
                  </p>
                )}
                {entry.status === 'failed' && (
                  <Feedback error>{entry.error}</Feedback>
                )}
                {retryable(entry) && !busy && (
                  <Button
                    type="button"
                    variant="subtle"
                    onClick={() =>
                      setEntries((current) =>
                        current.filter((item) => item.key !== entry.key),
                      )
                    }
                  >
                    Quitar
                  </Button>
                )}
              </li>
            ))}
          </ol>
        )}
        <SelectField
          label="Tipo de anexo"
          disabled={busy}
          value={kind}
          onChange={(event) => setKind(event.target.value as DocumentAnnexKind)}
        >
          {Object.entries(annexKinds).map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </SelectField>
        {kind === 'other' && (
          <InputField
            name="annexLabel"
            label="Describe el tipo (opcional)"
            maxLength={120}
            disabled={busy}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
        )}
        <label>
          Notas (opcional)
          <textarea
            maxLength={500}
            disabled={busy}
            placeholder="Información adicional sobre el anexo…"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        {error && <Feedback error>{error}</Feedback>}
        <div className="documents-actions annex-upload-actions">
          {busy && (
            <Button
              type="button"
              variant="subtle"
              onClick={() => active.current?.abort()}
            >
              Cancelar subida
            </Button>
          )}
          {finished ? (
            <Button type="button" onClick={onClose}>
              Cerrar
            </Button>
          ) : (
            <Button
              type="button"
              disabled={busy || !waiting}
              onClick={() => void upload()}
            >
              {entries.some((entry) => entry.status === 'failed')
                ? 'Reintentar'
                : waiting > 1
                  ? `Añadir ${waiting} anexos`
                  : 'Añadir anexo'}
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
