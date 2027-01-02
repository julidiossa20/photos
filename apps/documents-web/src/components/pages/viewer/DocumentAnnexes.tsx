import {
  annexKindLabel,
  annexKinds,
  type DocumentAnnexKind,
  type DocumentItem,
} from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { type ContextAction, ContextMenu } from '@photos/ui/ContextMenu';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { FieldHelp } from '@photos/ui/FieldHelp';
import { Icon } from '@photos/ui/Icon';
import { InputField } from '@photos/ui/InputField';
import { SelectField } from '@photos/ui/SelectField';
import { StatusBadge } from '@photos/ui/StatusBadge';
import { useFormErrors } from '@photos/ui/useFormErrors';
import { type FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, json, message } from '../../../api';
import { format, sizeLabel } from '../../../documentLabels';
import { DocumentDownload } from '../../views/DocumentDownload';
import { AnnexUploadDialog } from './AnnexUploadDialog';

type Confirm = {
  title: string;
  message: string;
  label: string;
  danger?: boolean;
  run: () => Promise<unknown>;
};

const annexHelp =
  'Añade archivos que forman parte de este documento, como justificantes de pago, páginas extra, apostillas o traducciones. Si se trata de otro documento con vida propia, usa «Relacionar documento».';

function AnnexEditor({
  parent,
  annex,
  onClose,
  onSaved,
}: {
  parent: string;
  annex: DocumentItem;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [kind, setKind] = useState<DocumentAnnexKind>(
    annex.annexKind ?? 'other',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const formErrors = useFormErrors();
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const element = event.currentTarget;
    const form = new FormData(element);
    setBusy(true);
    setError('');
    formErrors.clear();
    try {
      await api.documents(
        `/${parent}/annexes/${annex.id}`,
        json('PATCH', {
          name: String(form.get('name') ?? '').trim(),
          description: String(form.get('description') ?? '').trim(),
          annexKind: kind,
          ...(kind === 'other'
            ? {
                annexLabel: String(form.get('annexLabel') ?? '').trim() || null,
              }
            : {}),
        }),
      );
      onSaved();
    } catch (failure) {
      setError(formErrors.show(element, failure) ?? message(failure));
      setBusy(false);
    }
  }
  return (
    <Dialog title="Editar anexo" onClose={onClose} confirmUnsaved>
      <form className="documents-form" onSubmit={(event) => void save(event)}>
        <InputField
          name="name"
          label="Nombre visible"
          required
          maxLength={255}
          defaultValue={annex.name}
        />
        <SelectField
          label="Tipo de anexo"
          name="annexKind"
          value={kind}
          onChange={(event) => setKind(event.target.value as DocumentAnnexKind)}
        >
          {Object.entries(annexKinds).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        {kind === 'other' && (
          <InputField
            name="annexLabel"
            label="Describe el tipo (opcional)"
            maxLength={120}
            defaultValue={annex.annexLabel ?? ''}
          />
        )}
        <label>
          Notas (opcional)
          <textarea
            name="description"
            maxLength={500}
            defaultValue={annex.description}
          />
        </label>
        {formErrors.summary}
        {error && <Feedback error>{error}</Feedback>}
        <Button disabled={busy}>Guardar anexo</Button>
      </form>
    </Dialog>
  );
}

/** Complementary files that belong to the main document, kept apart from related documents. */
export function DocumentAnnexes({
  parent,
  admin,
  from,
  onChanged,
}: {
  parent: DocumentItem;
  admin: boolean;
  from: string;
  onChanged: () => void;
}) {
  const [annexes, setAnnexes] = useState<DocumentItem[]>();
  const [revision, reload] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<DocumentItem>();
  const [confirm, setConfirm] = useState<Confirm>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: Revision reloads the annexes after a change.
  useEffect(() => {
    const controller = new AbortController();
    void api
      .documents<DocumentItem[]>(`/${parent.id}/annexes`, {}, controller.signal)
      .then(
        (result) => {
          if (!controller.signal.aborted) setAnnexes(result);
        },
        (failure) => {
          // Keep the list unknown: an empty list would claim there are no annexes.
          if (!controller.signal.aborted) {
            setAnnexes(undefined);
            setError(message(failure));
          }
        },
      );
    return () => controller.abort();
  }, [parent.id, revision]);
  const refresh = () => {
    setError('');
    reload((value) => value + 1);
    onChanged();
  };
  async function move(index: number, step: number) {
    if (!annexes || busy) return;
    const ids = annexes.map((annex) => annex.id);
    const target = index + step;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target] as string, ids[index] as string];
    setBusy(true);
    setError('');
    try {
      await api.documents(`/${parent.id}/annexes/order`, json('PUT', { ids }));
      refresh();
    } catch (failure) {
      setError(message(failure));
      reload((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }
  const canManage = parent.canOrganize && !parent.trashed;
  const count = annexes?.length ?? parent.annexCount ?? 0;
  function actions(annex: DocumentItem, index: number): ContextAction[] {
    const list: ContextAction[] = [];
    if (annex.canOrganize)
      list.push({
        label: 'Editar anexo',
        icon: 'edit',
        onSelect: () => setEditing(annex),
      });
    if (canManage && annexes && annexes.length > 1) {
      list.push(
        {
          label: 'Subir en la lista',
          icon: 'up',
          disabled: busy || index === 0,
          onSelect: () => void move(index, -1),
        },
        {
          label: 'Bajar en la lista',
          icon: 'down',
          disabled: busy || index === annexes.length - 1,
          onSelect: () => void move(index, 1),
        },
      );
    }
    if (canManage && annex.canOrganize)
      list.push(
        {
          label: 'Desvincular y enviar a la bandeja',
          icon: 'inbox',
          onSelect: () =>
            setConfirm({
              title: 'Desvincular anexo',
              message: `«${annex.name}» dejará de ser anexo y quedará en la bandeja de entrada para organizarlo. El archivo se conserva.`,
              label: 'Desvincular',
              run: () =>
                api.documents(
                  `/${parent.id}/annexes/${annex.id}/detach`,
                  json('POST', { mode: 'unlink' }),
                ),
            }),
        },
        {
          label: 'Convertir en documento independiente',
          icon: 'document',
          onSelect: () =>
            setConfirm({
              title: 'Convertir en documento independiente',
              message: `«${annex.name}» pasará a ser un documento normal en la misma carpeta. El archivo se conserva.`,
              label: 'Convertir',
              run: () =>
                api.documents(
                  `/${parent.id}/annexes/${annex.id}/detach`,
                  json('POST', { mode: 'independent' }),
                ),
            }),
        },
      );
    if (annex.state === 'published')
      list.push({
        label: admin ? 'Enviar a Papelera' : 'Solicitar eliminación',
        icon: 'trash',
        danger: true,
        onSelect: () =>
          setConfirm({
            title: admin ? 'Enviar anexo a Papelera' : 'Solicitar eliminación',
            message: admin
              ? `«${annex.name}» irá a la Papelera. Podrás recuperarlo desde allí mientras el documento principal exista.`
              : `Se pedirá a una persona administradora que elimine «${annex.name}».`,
            label: admin ? 'Enviar a Papelera' : 'Solicitar',
            danger: true,
            run: () =>
              api.documents(
                `/${annex.id}`,
                json('PATCH', {
                  action: admin ? 'trash' : 'request-removal',
                }),
              ),
          }),
      });
    return list;
  }
  return (
    <section className="document-annexes" aria-labelledby="document-annexes">
      <header>
        <h2 id="document-annexes">
          <Icon name="attach" /> Documentos anexos ({count})
        </h2>
        <FieldHelp label="Documentos anexos" text={annexHelp} inline />
        {canManage && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => setAdding(true)}
          >
            <Icon name="plus" /> Añadir anexo
          </Button>
        )}
      </header>
      {error && annexes && <Feedback error>{error}</Feedback>}
      {!annexes && error ? (
        <div className="documents-block-error" role="alert">
          <p>
            No pudimos cargar los anexos: {error} Los archivos no se han
            modificado.
          </p>
          <Button
            variant="subtle"
            onClick={() => {
              setError('');
              reload((value) => value + 1);
            }}
          >
            Reintentar
          </Button>
        </div>
      ) : !annexes ? (
        <p role="status">Cargando anexos…</p>
      ) : annexes.length === 0 ? (
        <p className="document-annexes-empty">
          Este documento no tiene anexos.
          {canManage &&
            ' Añade recibos, justificantes, certificados o traducciones para tenerlos junto al original.'}
        </p>
      ) : (
        <ol className="document-annexes-list">
          {annexes.map((annex, index) => {
            const readable = annex.state === 'published';
            const menu = actions(annex, index);
            return (
              <li key={annex.id}>
                <span className="document-annex-icon" aria-hidden="true">
                  <Icon name="document" />
                </span>
                <div className="document-annex-body">
                  <Link
                    to={`/view/${annex.id}`}
                    state={{ from }}
                    title={annex.name}
                  >
                    {annex.name}
                  </Link>
                  <p>
                    <span
                      className="document-annex-kind"
                      data-kind={annex.annexKind}
                    >
                      {annexKindLabel(annex)}
                    </span>{' '}
                    · {format(annex)} · {sizeLabel(annex.size)} ·{' '}
                    <time dateTime={annex.documentDate ?? annex.createdAt}>
                      {annex.documentDate ??
                        new Date(annex.createdAt).toLocaleDateString('es')}
                    </time>
                    {annex.state === 'pending' && (
                      <>
                        {' '}
                        <StatusBadge tone="warning">
                          Pendiente de revisión
                        </StatusBadge>
                      </>
                    )}
                  </p>
                  {annex.description && (
                    <p className="document-annex-note">{annex.description}</p>
                  )}
                </div>
                <div className="document-annex-actions">
                  <Link
                    className="document-annex-button"
                    to={`/view/${annex.id}`}
                    state={{ from }}
                    title="Ver anexo"
                    aria-label={`Ver ${annex.name}`}
                  >
                    <Icon name="eye" />
                  </Link>
                  {(readable || admin) && (
                    <DocumentDownload
                      id={annex.id}
                      className="document-annex-button"
                      fileName={annex.originalName}
                      mimeType={annex.mime}
                      title="Descargar anexo"
                      label={`Descargar ${annex.name}`}
                    >
                      <Icon name="download" />
                    </DocumentDownload>
                  )}
                  {menu.length > 0 && (
                    <ContextMenu
                      label={`Más acciones para ${annex.name}`}
                      actions={menu}
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {annexes && annexes.length > 0 && parent.state === 'published' && (
        <DocumentDownload
          id={parent.id}
          asset="bundle.zip"
          className="document-annexes-bundle"
          fileName={`${parent.name}.zip`}
          mimeType="application/zip"
        >
          <Icon name="download" /> Descargar con anexos (ZIP)
        </DocumentDownload>
      )}
      {adding && (
        <AnnexUploadDialog
          parent={parent}
          onClose={() => setAdding(false)}
          onUploaded={refresh}
        />
      )}
      {editing && (
        <AnnexEditor
          parent={parent.id}
          annex={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            refresh();
          }}
        />
      )}
      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          message={confirm.message}
          confirmLabel={confirm.label}
          danger={confirm.danger ?? false}
          onClose={() => setConfirm(undefined)}
          onConfirm={async () => {
            await confirm.run();
            refresh();
          }}
        />
      )}
    </section>
  );
}
