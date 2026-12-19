import type { FileIntegrity, StorageOverview } from '@photos/shared';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { android, api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
import { HelpLink } from '../Help/HelpLink';
import styles from './StoragePage.module.css';

const number = new Intl.NumberFormat('es', { maximumFractionDigits: 2 });
const integrityLabel: Record<FileIntegrity, string> = {
  ok: 'El SHA-256 coincide.',
  missing: 'El original falta en el volumen.',
  'size-mismatch': 'El tamaño del original difiere del registrado.',
  'hash-mismatch': 'El SHA-256 del original difiere del registrado.',
};

function space(bytes: number) {
  if (bytes < 1024) return `${number.format(bytes)} B`;
  if (bytes < 1024 ** 2) return `${number.format(bytes / 1024)} KiB`;
  if (bytes < 1024 ** 3) return `${number.format(bytes / 1024 ** 2)} MiB`;
  return `${number.format(bytes / 1024 ** 3)} GiB`;
}

function Usage({
  label,
  item,
}: {
  label: string;
  item: { count: number; bytes: number };
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <strong>{space(item.bytes)}</strong> · {number.format(item.count)}{' '}
        archivos
      </dd>
    </div>
  );
}

export default function StoragePage() {
  const [data, setData] = useState<StorageOverview>();
  const [loadError, setLoadError] = useState('');
  const [request, setRequest] = useState({});
  const [checking, setChecking] = useState<string>();
  const [result, setResult] = useState<{
    id: string;
    message: string;
    error: boolean;
  }>();
  const verification = useRef<AbortController>(undefined);

  // biome-ignore lint/correctness/useExhaustiveDependencies: requests are replaced on retry.
  useEffect(() => {
    const active = new AbortController();
    void api.storageOverview(active.signal).then(
      (value) => {
        if (!active.signal.aborted) setData(value);
      },
      (failure) => {
        if (!active.signal.aborted) setLoadError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, [request]);
  useEffect(() => () => verification.current?.abort(), []);

  async function check(id: string) {
    if (verification.current) return;
    const active = new AbortController();
    verification.current = active;
    setChecking(id);
    setResult(undefined);
    try {
      const { status } = await api.verifyOriginal(id, active.signal);
      if (!active.signal.aborted)
        setResult({
          id,
          message: integrityLabel[status],
          error: status !== 'ok',
        });
    } catch (failure) {
      if (!active.signal.aborted)
        setResult({ id, message: errorMessage(failure), error: true });
    } finally {
      verification.current = undefined;
      if (!active.signal.aborted) setChecking(undefined);
    }
  }

  return (
    <div className={styles.page}>
      <PageHeading
        title="Almacenamiento"
        actions={<HelpLink article="storage" topic="almacenamiento" />}
      />
      {loadError && (
        <Feedback error>
          {loadError}{' '}
          <Button
            type="button"
            variant="subtle"
            onClick={() => {
              setLoadError('');
              setRequest({});
            }}
          >
            Reintentar
          </Button>
        </Feedback>
      )}
      {!data && !loadError && (
        <Feedback>Calculando el espacio de tu biblioteca…</Feedback>
      )}
      {data && (
        <>
          <Panel>
            <h2>Uso del espacio</h2>
            <dl className={styles.usage}>
              <Usage
                label="Originales"
                item={{
                  count:
                    data.photographs.count +
                    data.videos.count +
                    (data.documents?.count ?? 0),
                  bytes:
                    data.photographs.bytes +
                    data.videos.bytes +
                    (data.documents?.bytes ?? 0),
                }}
              />
              <Usage label="Fotografías" item={data.photographs} />
              <Usage label="Vídeos" item={data.videos} />
              {data.documents && (
                <Usage
                  label="Originales exclusivos de Documents"
                  item={data.documents}
                />
              )}
              {data.derivatives ? (
                <Usage
                  label="Miniaturas y vistas previas"
                  item={data.derivatives}
                />
              ) : (
                <div>
                  <dt>Miniaturas y vistas previas</dt>
                  <dd>Medición no disponible.</dd>
                </div>
              )}
            </dl>
          </Panel>
          <Panel>
            <h2>Archivos más grandes</h2>
            {data.largest.length ? (
              <ul className={styles.files}>
                {data.largest.map((item) => (
                  <li key={item.id}>
                    <div className={styles.row}>
                      <Link
                        to={`/library/${item.id}`}
                        state={{ galleryEntry: true }}
                      >
                        {item.name}
                      </Link>
                      <span>
                        {space(item.bytes)}
                        {item.trashed && ' · Papelera'}
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={Boolean(checking)}
                        onClick={() => void check(item.id)}
                        aria-label={`Verificar SHA-256 de ${item.name}`}
                      >
                        {checking === item.id
                          ? 'Verificando…'
                          : 'Verificar SHA-256'}
                      </Button>
                    </div>
                    {result?.id === item.id && (
                      <Feedback error={result.error}>{result.message}</Feedback>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p>Aún no hay archivos en el catálogo.</p>
            )}
          </Panel>
          <Panel>
            <h2>Papelera y originales sin vínculo</h2>
            <dl className={styles.usage}>
              <Usage label="Papelera" item={data.trash} />
              <Usage
                label="Originales registrados sin vínculo"
                item={data.unlinked}
              />
            </dl>
            <p>Ambos recuentos están incluidos en el espacio de originales.</p>
            <ButtonLink variant="secondary" to="/library?view=trash">
              Abrir Papelera
            </ButtonLink>
          </Panel>
        </>
      )}
      <Panel>
        <h2>Exportación y respaldos</h2>
        <p>
          La administración puede exportar tu biblioteca a otro volumen,
          verificarla y restaurarla en una cuenta vacía.
        </p>
        <ButtonLink
          variant="secondary"
          to={`${android ? '' : '/auth'}/help/storage#inventario-exportación-y-respaldos`}
          reloadDocument={!android}
        >
          Ver inventario y respaldo
        </ButtonLink>
      </Panel>
    </div>
  );
}
