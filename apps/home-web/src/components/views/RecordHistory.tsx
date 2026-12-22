import { ShortList } from './ShortList';
import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { useEffect, useState } from 'react';
import { api, message } from '../../client';
import type { Group } from '../../RecordForm';

export function History({ group, id }: { group: Group; id: string }) {
  const [rows, setRows] =
    useState<
      {
        id: string;
        operation: string;
        createdAt: string;
        actor: string | null;
        effective: string | null;
      }[]
    >();
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    void api
      .home<
        | {
            items: {
              id: string;
              operation: string;
              createdAt: string;
              actor: string | null;
              effective: string | null;
            }[];
            nextOffset: number | null;
          }
        | {
            id: string;
            operation: string;
            createdAt: string;
            actor: string | null;
            effective: string | null;
          }[]
      >(`/history/${group}/${id}?offset=${attempt * 100}`, {}, request.signal)
      .then(
        (result) => {
          if (request.signal.aborted) return;
          const page = Array.isArray(result) ? result : result.items;
          setNext(Array.isArray(result) ? null : result.nextOffset);
          setRows((previous) =>
            attempt ? [...(previous ?? []), ...page] : page,
          );
        },
        (failure) => {
          if (!request.signal.aborted) setError(message(failure));
        },
      );
    return () => request.abort();
  }, [group, id, attempt]);
  const names: Record<string, string> = {
    created: 'Creación',
    updated: 'Edición',
    removed: 'Registro corregido',
    paid: 'Pago registrado',
    paid_reversed: 'Pago revertido',
    payment_corrected: 'Pago corregido',
    payment_reversed: 'Pago revertido',
    recurrence_withdrawn: 'Vencimiento retirado',
    payment_voided: 'Gasto del pago anulado',
  };
  if (error) return <Feedback error>{error}</Feedback>;
  if (!rows) return <Feedback>Cargando historial…</Feedback>;
  return (
    <>
      <ShortList
        empty="Todavía no hay acciones en el historial."
        items={rows.map(
          (row) =>
            `${names[row.operation] ?? 'Actualización'} · ${row.actor ?? 'Cuenta'}${row.effective && row.effective !== row.actor ? ` como ${row.effective}` : ''} · ${new Date(row.createdAt).toLocaleString('es')}`,
        )}
      />
      {next !== null && (
        <Button variant="secondary" onClick={() => retry((value) => value + 1)}>
          Cargar más historial
        </Button>
      )}
    </>
  );
}
