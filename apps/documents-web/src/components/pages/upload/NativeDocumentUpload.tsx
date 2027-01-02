import {
  type NativeFile,
  nativeErrorCode,
  PhotosFiles,
  PhotosTransfer,
  type TransferSource,
} from '@photos/native';
import {
  actionError,
  localFileSource,
  TransfersPanel,
  transferRequests,
} from '@photos/native/panels';
import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { Icon } from '@photos/ui/Icon';
import { IconButton } from '@photos/ui/IconButton';
import { InputField } from '@photos/ui/InputField';
import { useState } from 'react';
import { movePage, removePage, scanFileName } from './pageOrder';

/**
 * Android upload: documents and photographed pages go to the native queue,
 * which keeps sending them in the background and leaves them in the inbox.
 */
export function NativeDocumentUpload({
  close,
  changed,
}: {
  close(): void;
  changed(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pages, setPages] = useState<NativeFile[]>([]);
  const [name, setName] = useState('');

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (reason) {
      setError(actionError(nativeErrorCode(reason), failure));
    } finally {
      setBusy(false);
    }
  }

  async function enqueue(files: NativeFile[], source: TransferSource) {
    if (!files.length) return;
    await PhotosTransfer.enqueue({
      items: transferRequests(files, 'document', source),
    });
    setNotice(
      files.length === 1
        ? 'Se añadió 1 archivo a la cola.'
        : `Se añadieron ${files.length} archivos a la cola.`,
    );
    changed();
  }

  const choose = () =>
    run(async () => {
      const { files } = await PhotosFiles.pickDocuments({ multiple: true });
      await enqueue(files, 'manual');
    }, 'No se pudieron añadir los documentos a la cola.');

  const capture = () =>
    run(async () => {
      const { file } = await PhotosFiles.capturePhoto();
      setPages((current) => [...current, file]);
    }, 'No se pudo hacer la foto.');

  const save = () =>
    run(async () => {
      const { file } = await PhotosFiles.buildPdf({
        pages: pages.map((page) => page.uri),
        fileName: scanFileName(name),
      });
      await enqueue([file], 'capture');
      setPages([]);
      setName('');
    }, 'No se pudo crear el PDF con las páginas.');

  return (
    <Dialog
      title="Subir documentos"
      onClose={() => {
        if (!busy) close();
      }}
      wide
    >
      <div className="documents-wizard">
        <p>
          Los archivos se envían en segundo plano, aunque cierres la aplicación,
          y quedan en la bandeja de entrada para organizarlos después.
        </p>
        {error && <Feedback error>{error}</Feedback>}
        {notice && <Feedback>{notice}</Feedback>}
        <section className="documents-wizard-card">
          <h3>Elige qué subir</h3>
          <div className="documents-source-cards">
            <button
              type="button"
              className="documents-choice-card"
              disabled={busy}
              onClick={() => void choose()}
            >
              <Icon name="document" />
              <span>
                <strong>Elegir documentos</strong>
                <small>Uno o varios archivos del teléfono.</small>
              </span>
            </button>
            <button
              type="button"
              className="documents-choice-card"
              disabled={busy}
              onClick={() => void capture()}
            >
              <Icon name="photos" />
              <span>
                <strong>
                  {pages.length
                    ? 'Fotografiar otra página'
                    : 'Fotografiar páginas'}
                </strong>
                <small>Se unen en un PDF antes de guardarlo.</small>
              </span>
            </button>
          </div>
        </section>
        {pages.length > 0 && (
          <section className="documents-wizard-card">
            <h3>Revisa las páginas</h3>
            <ol className="documents-captured-pages">
              {pages.map((page, index) => (
                <li key={page.uri}>
                  <img
                    src={localFileSource(page.uri)}
                    alt={`Página ${index + 1}`}
                  />
                  <span>Página {index + 1}</span>
                  <IconButton
                    icon="up"
                    label={`Subir la página ${index + 1}`}
                    disabled={busy || index === 0}
                    onClick={() =>
                      setPages((current) => movePage(current, index, -1))
                    }
                  />
                  <IconButton
                    icon="down"
                    label={`Bajar la página ${index + 1}`}
                    disabled={busy || index === pages.length - 1}
                    onClick={() =>
                      setPages((current) => movePage(current, index, 1))
                    }
                  />
                  <IconButton
                    icon="trash"
                    label={`Quitar la página ${index + 1}`}
                    disabled={busy}
                    onClick={() =>
                      setPages((current) => removePage(current, index))
                    }
                  />
                </li>
              ))}
            </ol>
            <InputField
              label="Nombre del documento (opcional)"
              name="scanName"
              hint="Si lo dejas vacío, se usa la fecha."
              maxLength={120}
              value={name}
              disabled={busy}
              onChange={(event) => setName(event.currentTarget.value)}
            />
            <div className="documents-actions">
              <Button type="button" disabled={busy} onClick={() => void save()}>
                Guardar PDF ({pages.length}{' '}
                {pages.length === 1 ? 'página' : 'páginas'})
              </Button>
              <Button
                type="button"
                variant="subtle"
                disabled={busy}
                onClick={() => setPages([])}
              >
                Descartar páginas
              </Button>
            </div>
          </section>
        )}
        <TransfersPanel target="document" title="Cargas de documentos" />
      </div>
    </Dialog>
  );
}
