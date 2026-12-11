import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import styles from './LibraryUpload.module.css';

type Page = Awaited<ReturnType<typeof api.familyContributions>>;
type Option = { id: string; name: string };

export function FamilyContributions({
  albums,
  members,
}: {
  albums: Option[];
  members: Option[];
}) {
  const [page, setPage] = useState<Page>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const active = new AbortController();
    void api.familyContributions(undefined, active.signal).then(
      (value) => {
        if (!active.signal.aborted) setPage(value);
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, []);
  async function run(operation: () => Promise<Page>) {
    setBusy(true);
    setError('');
    try {
      setPage(await operation());
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  async function review(
    id: string,
    action: Parameters<typeof api.resolveContribution>[1],
  ) {
    await run(async () => {
      await api.resolveContribution(id, action);
      return api.familyContributions();
    });
  }
  return (
    <Panel>
      <h2>Aportaciones pendientes</h2>
      <Button
        type="button"
        variant="secondary"
        disabled={busy}
        onClick={() => void run(() => api.familyContributions())}
      >
        Actualizar aportaciones
      </Button>
      {error && <Feedback error>{error}</Feedback>}
      {!page && !error && <Feedback>Buscando aportaciones…</Feedback>}
      {page?.items.length === 0 && <p>No hay aportaciones por revisar.</p>}
      <ul className={styles.history}>
        {page?.items.map((item) => (
          <li key={item.id}>
            <strong>{item.title ?? 'Archivo aportado'}</strong>
            <span>{item.author ?? 'Cuenta familiar'}</span>
            {item.ready ? (
              <a
                href={api.contributionPreview(item.id, item.kind === 'video')}
                target="_blank"
                rel="noreferrer"
              >
                Abrir vista previa
              </a>
            ) : (
              <span>Vista previa en preparación</span>
            )}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const albumId = String(data.get('album') ?? '') || undefined;
                const selection = data.getAll('member').map(String);
                void review(item.id, {
                  action: 'approve',
                  albumId,
                  members: data.has('restrict') ? selection : undefined,
                });
              }}
            >
              <label>
                Álbum de destino{' '}
                <select name="album">
                  <option value="">Sin organizar (solo administración)</option>
                  {albums.map((album) => (
                    <option key={album.id} value={album.id}>
                      {album.name}
                    </option>
                  ))}
                </select>
              </label>
              <details>
                <summary>Permisos individuales</summary>
                <label>
                  <input type="checkbox" name="restrict" /> Limitar a los
                  miembros elegidos
                </label>
                {members.map((member) => (
                  <label key={member.id}>
                    <input type="checkbox" name="member" value={member.id} />{' '}
                    {member.name}
                  </label>
                ))}
              </details>
              <Button type="submit" disabled={busy}>
                Aprobar aportación
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => void review(item.id, { action: 'reject' })}
              >
                Rechazar aportación
              </Button>
            </form>
          </li>
        ))}
      </ul>
      {page?.next && (
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() =>
            void run(() => api.familyContributions(page.next ?? undefined))
          }
        >
          Más aportaciones
        </Button>
      )}
    </Panel>
  );
}
