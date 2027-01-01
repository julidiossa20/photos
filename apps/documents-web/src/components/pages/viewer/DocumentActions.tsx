import type { DocumentItem } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Icon } from '@photos/ui/Icon';

export function DocumentActions({
  item,
  admin,
  original,
  busy,
  change,
  setEdit,
  setConfirm,
  from,
  seeHistory,
  setSeeHistory,
}: {
  item: DocumentItem;
  admin: boolean;
  original: boolean;
  busy: boolean;
  change: (input: unknown) => Promise<void>;
  setEdit: (value: boolean) => void;
  setConfirm: (value: { action: string; title: string }) => void;
  from: string;
  seeHistory: boolean;
  setSeeHistory: (value: boolean) => void;
}) {
  return (
    <div className="documents-form">
      {original && (
        <Button
          variant="secondary"
          aria-pressed={item.favorite}
          disabled={busy}
          onClick={() => void change({ favorite: !item.favorite })}
        >
          <Icon name="favorite" />
          {item.favorite ? 'Quitar de Favoritos' : 'Añadir a Favoritos'}
        </Button>
      )}
      {item.canOrganize && !item.trashed && (
        <Button variant="secondary" onClick={() => setEdit(true)}>
          Editar datos y destino
        </Button>
      )}
      {item.canOrganize && original && !item.annexOf && (
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() =>
            void change({
              action: item.archived ? 'unarchive' : 'archive',
            })
          }
        >
          {item.archived ? 'Desarchivar' : 'Archivar'}
        </Button>
      )}
      {admin && item.state === 'pending' && (
        <div className="documents-actions">
          <Button
            disabled={busy}
            onClick={() => void change({ action: 'approve' })}
          >
            Aprobar aportación
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              setConfirm({
                action: 'reject',
                title: 'Rechazar aportación',
              })
            }
          >
            Rechazar
          </Button>
        </div>
      )}
      {admin && item.trashed && (
        <Button
          disabled={busy}
          onClick={() => void change({ action: 'restore' })}
        >
          Restaurar
        </Button>
      )}
      {original && (
        <Button
          variant="danger"
          onClick={() =>
            setConfirm({
              action: admin ? 'trash' : 'request-removal',
              title: admin ? 'Enviar a Papelera' : 'Solicitar eliminación',
            })
          }
        >
          {admin ? 'Enviar a Papelera' : 'Solicitar eliminación'}
        </Button>
      )}
      {admin && from.includes('view=removals') && (
        <div className="documents-actions">
          <Button
            variant="danger"
            onClick={() =>
              setConfirm({
                action: 'approve-removal',
                title: 'Aprobar eliminación',
              })
            }
          >
            Aprobar eliminación
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              setConfirm({
                action: 'reject-removal',
                title: 'Rechazar eliminación',
              })
            }
          >
            Rechazar solicitud
          </Button>
        </div>
      )}
      <Button
        variant="subtle"
        aria-expanded={seeHistory}
        onClick={() => setSeeHistory(!seeHistory)}
      >
        Historial
      </Button>
    </div>
  );
}
