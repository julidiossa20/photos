import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { MediaImage } from './MediaImage';
import styles from './Suggestions.module.css';

export type Candidate = Awaited<
  ReturnType<typeof api.suggestions>
>['groups'][number]['members'][number];

export function Origins({ id }: { id: string }) {
  const [origin, setOrigin] =
    useState<Awaited<ReturnType<typeof api.mediaOrigin>>>();
  const [links, setLinks] =
    useState<Awaited<ReturnType<typeof api.mediaReferences>>>();
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    void Promise.all([
      api.mediaOrigin(id, request.signal),
      api.mediaReferences(id, request.signal),
    ]).then(
      ([data, assignments]) => {
        if (!request.signal.aborted) {
          setLinks(assignments);
          setOrigin(data);
        }
      },
      (failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => request.abort();
  }, [id]);
  if (error) return <p role="alert">{error}</p>;
  if (!origin) return <p>Consultando orígenes…</p>;
  return (
    <div>
      <h4>Referencias y asignaciones</h4>
      {links?.length ? (
        <ul>
          {links.map((link) => (
            <li key={link.id}>
              {link.kind === 'album' ? 'Álbum' : 'Carpeta'} ·{' '}
              {link.path.map((part) => part.name).join(' / ')}
            </li>
          ))}
        </ul>
      ) : (
        <p>Sin asignaciones visibles.</p>
      )}
      <h4>Orígenes registrados</h4>
      <ul>
        {origin.sources.map((source) => (
          <li key={source.id}>
            {[
              source.originalName,
              source.relativePath,
              source.importedAt,
              source.method,
            ]
              .filter(Boolean)
              .join(' · ')}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Preview({ row, number }: { row: Candidate; number: number }) {
  const { id } = row;
  return (
    <Link to={`/library/${id}`}>
      <strong>
        {row.photo ? 'Foto' : 'Vídeo'} {number} · {row.name}
      </strong>
      <MediaImage
        id={id}
        kind={row.photo ? 'preview' : 'thumbnail'}
        alt="Ampliar y ver los datos del archivo"
        lazy
      />
      <span>
        {[
          row.taken?.slice(0, 10),
          row.width && row.height ? `${row.width} × ${row.height}` : null,
          `${new Intl.NumberFormat('es', { maximumFractionDigits: 2 }).format(row.bytes / 1024)} KiB`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </Link>
  );
}

function rating(item: Candidate) {
  return (
    Math.log2(1 + (item.pixels ?? 0) / 1000000) +
    Math.log2(1 + (item.focus ?? 0) / 100) +
    (item.exposure ?? 0) +
    (item.taken ? 0.25 : 0)
  );
}
export function Comparison({
  members,
  category,
  signature,
  onDone,
}: {
  members: Candidate[];
  category: string;
  signature: string;
  onDone: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const best = members.reduce((first, next) =>
    rating(next) > rating(first) ? next : first,
  );
  const reasons: string[] = [];
  if (members.some((row) => (row.pixels ?? 0) < (best.pixels ?? 0)))
    reasons.push('mayor resolución');
  if (
    best.focus !== null &&
    members.some(
      (row) => row.focus !== null && Number(row.focus) < Number(best.focus),
    )
  )
    reasons.push('más nitidez estimada');
  if (
    best.exposure !== null &&
    members.some(
      (row) =>
        row.exposure !== null && Number(row.exposure) < Number(best.exposure),
    )
  )
    reasons.push('menos zonas oscuras o saturadas');
  if (best.taken && members.some((row) => !row.taken))
    reasons.push('conserva la fecha');
  async function finish(trash: boolean) {
    if (trash && !selected.length) return;
    setBusy(true);
    try {
      if (trash) {
        for (const id of selected) {
          await api.editMedia(id, { trashed: true });
          setSelected((previous) => previous.filter((value) => value !== id));
        }
      } else await api.reviewSuggestion(category, signature);
      onDone();
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  }
  return (
    <article className={styles.pair}>
      {members.map((row, index) => (
        <div key={row.id} className={styles.card}>
          {row === best && reasons.length > 0 && (
            <p className={styles.badge}>
              <strong>Recomendada</strong> · {reasons.join(', ')}
            </p>
          )}
          <Preview row={row} number={index + 1} />
          {category === 'duplicate' ? (
            <>
              <p>
                Un original almacenado · {row.total} orígenes. Ahorro estimado:{' '}
                {(((row.total - 1) * row.bytes) / 1048576).toFixed(2)} MiB.
                Espacio recuperable al retirar un origen: 0 bytes.
              </p>
              <Origins id={row.id} />
            </>
          ) : (
            <label>
              <input
                type="checkbox"
                disabled={busy}
                checked={selected.includes(row.id)}
                onChange={(event) =>
                  setSelected(
                    event.target.checked
                      ? [...selected, row.id]
                      : selected.filter((id) => id !== row.id),
                  )
                }
              />
              Enviar foto {index + 1} a Papelera
            </label>
          )}
        </div>
      ))}
      <div className={styles.decision}>
        {error && <p role="alert">{error}</p>}
        <Button
          variant="secondary"
          disabled={busy || selected.length > 0}
          onClick={() => void finish(false)}
        >
          {members.length > 1
            ? 'Conservar todas y marcar como revisado'
            : 'Marcar como revisado'}
        </Button>
        {category !== 'duplicate' && (
          <Button
            variant="danger"
            disabled={busy || !selected.length}
            onClick={() => setConfirming(true)}
          >
            Enviar a Papelera ({selected.length})…
          </Button>
        )}
      </div>
      {confirming && (
        <ConfirmDialog
          title="Enviar a Papelera"
          message={`Se enviarán ${selected.length} archivos a Papelera. Dejarán de verse en álbumes, carpetas y presentaciones. Quienes los comparten perderán el acceso. Puedes restaurarlos desde Papelera.`}
          confirmLabel="Enviar a Papelera"
          danger
          onConfirm={() => finish(true)}
          onClose={() => setConfirming(false)}
        />
      )}
    </article>
  );
}
