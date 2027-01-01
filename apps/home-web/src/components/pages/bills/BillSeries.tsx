import { billFrequencies, nextBillDates } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { type FormEvent, useEffect, useState } from 'react';
import {
  api,
  decimal,
  type Item,
  json,
  message,
  minorUnits,
  today,
} from '../../../client';
import { Amount } from '../../../FinancialPrivacy';
import './bills.css';

type Plan = {
  name: string;
  provider: string;
  state: 'active' | 'paused' | 'ended';
  type: 'fixed' | 'variable';
  anchor: string;
  reference: number;
  frequency: number;
  estimate: string | null;
  reminder: number | null;
  notes: string;
};
type Entry = {
  id: string;
  due: string;
  period: string;
  amount: string | null;
  paid: string | null;
  cancelled: boolean;
  received: string | null;
};
export function BillSeries({
  item,
  changed,
  edit,
}: {
  item: Item;
  changed(): void;
  edit(item: Item): void;
}) {
  const plan = item.schedule as Plan | null;
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [frequency, setFrequency] = useState(plan?.frequency ?? 1);
  const [anchor, setAnchor] = useState(() =>
    plan && plan.anchor >= today() ? plan.anchor : today(),
  );
  const [state, setState] = useState(plan?.state);
  const [mode, setMode] = useState(plan?.type);
  const upcoming = entries.findLast(
    (entry) => !entry.paid && !entry.cancelled && entry.due >= today(),
  );
  const known = entries.filter((entry) => !entry.cancelled && entry.amount);
  const paid = entries.filter(
    (entry) => entry.paid?.slice(0, 7) === String(item.due).slice(0, 7),
  );
  const sum = (list: Entry[]) =>
    list.reduce((total, row) => total + BigInt(row.amount ?? '0'), 0n);
  const currency = String(item.currency);
  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    void api
      .home<Entry[]>(`/bills/${item.id}/history`, {}, request.signal)
      .then((result) => {
        if (request.signal.aborted) return;
        setEntries(result);
      })
      .catch((reason) => {
        if (!request.signal.aborted) setError(message(reason));
      });
    return () => request.abort();
  }, [open, item.id]);
  async function action(operation: 'schedule' | 'cancel', body: unknown) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await api.home(`/bills/${item.id}/${operation}`, json('POST', body));
      setOpen(false);
      changed();
    } catch (reason) {
      setError(message(reason));
    } finally {
      setSaving(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      state === 'ended' &&
      !window.confirm(
        '¿Finalizar el servicio? Los periodos ya recibidos y pagos se conservarán.',
      )
    )
      return;
    const values = new FormData(event.currentTarget);
    const text = (key: string) => String(values.get(key) ?? '').trim();
    try {
      void action('schedule', {
        name: text('name'),
        provider: text('provider'),
        frequency,
        anchor,
        type: mode,
        estimate: text('estimate') ? minorUnits(text('estimate')) : null,
        reminder: text('reminder') ? Number(text('reminder')) : null,
        notes: text('notes'),
        state,
      });
    } catch (reason) {
      setError(message(reason));
    }
  }
  return (
    <>
      <Button
        variant="subtle"
        onClick={() => {
          setOpen(true);
          setError('');
        }}
      >
        {plan ? 'Servicio e historial' : 'Detalle e historial'}
      </Button>
      {open && (
        <Dialog
          title={String(item.name)}
          onClose={() => {
            if (!saving) setOpen(false);
          }}
        >
          <div className="bill-series">
            <p>
              {String(item.provider || '')} · {String(item.country)} ·{' '}
              {currency}
            </p>
            <p>
              {upcoming
                ? `Próximo vencimiento: ${upcoming.due}`
                : 'Sin próximos vencimientos'}
            </p>
            {known.length > 0 && (
              <p>
                Último importe facturado:{' '}
                <Amount
                  value={BigInt(known[0]?.amount ?? '0')}
                  currency={currency}
                />
              </p>
            )}
            {known.length > 1 && (
              <p>
                Promedio de importes reales:{' '}
                <Amount
                  value={
                    (sum(known) + BigInt(Math.floor(known.length / 2))) /
                    BigInt(known.length)
                  }
                  currency={currency}
                />
              </p>
            )}
            {paid.length > 0 && (
              <p>
                Total pagado en {String(item.due).slice(0, 7)}:{' '}
                <Amount value={sum(paid)} currency={currency} />
              </p>
            )}
            <details open>
              <summary>Facturas por periodo</summary>
              {entries.map((row) => (
                <article key={row.id}>
                  <strong>
                    {row.period || 'Sin periodo facturado'} · {row.due}
                  </strong>
                  <span>
                    {row.cancelled
                      ? 'Cancelada'
                      : row.paid
                        ? `Pagada el ${row.paid}`
                        : row.due < today()
                          ? 'Vencida'
                          : row.amount
                            ? 'Pendiente de pago'
                            : 'Programada'}
                  </span>
                  {row.amount && (
                    <Amount value={BigInt(row.amount)} currency={currency} />
                  )}
                  {!row.cancelled && !row.paid && (
                    <Button
                      variant="subtle"
                      onClick={() => {
                        setOpen(false);
                        edit({ ...row, markReceived: true });
                      }}
                    >
                      Abrir periodo
                    </Button>
                  )}
                </article>
              ))}
            </details>
            {plan && (
              <details>
                <summary>
                  Programación ·{' '}
                  {plan.state === 'active'
                    ? 'Activa'
                    : plan.state === 'paused'
                      ? 'Pausada'
                      : 'Finalizada'}
                </summary>
                <p>
                  Solo cambian los próximos vencimientos sin recibir ni
                  personalizar. Las facturas anteriores y sus pagos se
                  conservan.
                </p>
                {plan.state !== 'ended' && (
                  <form className="home-fields" onSubmit={save}>
                    <label>
                      Estado
                      <select
                        value={state}
                        onChange={(event) =>
                          setState(event.target.value as Plan['state'])
                        }
                      >
                        <option value="active">Activa</option>
                        <option value="paused">Pausar</option>
                        <option value="ended">Finalizar</option>
                      </select>
                    </label>
                    <fieldset
                      hidden={state !== 'active'}
                      disabled={state !== 'active'}
                      className="home-fields"
                    >
                      <label>
                        Nombre
                        <input
                          name="name"
                          required
                          maxLength={160}
                          defaultValue={plan.name}
                        />
                      </label>
                      <label>
                        Proveedor
                        <input
                          name="provider"
                          maxLength={160}
                          defaultValue={plan.provider}
                        />
                      </label>
                      <label>
                        Desde el vencimiento
                        <input
                          type="date"
                          min={today()}
                          value={anchor}
                          required
                          onChange={(event) => setAnchor(event.target.value)}
                        />
                      </label>
                      <label>
                        Frecuencia
                        <select
                          value={frequency}
                          onChange={(event) =>
                            setFrequency(Number(event.target.value))
                          }
                        >
                          {Object.entries(billFrequencies).map(
                            ([key, label]) => (
                              <option key={key} value={key}>
                                {label}
                              </option>
                            ),
                          )}
                        </select>
                      </label>
                      <p>
                        Después:{' '}
                        {nextBillDates(
                          anchor,
                          frequency,
                          anchor === plan.anchor ? plan.reference : undefined,
                        ).join(' · ')}
                      </p>
                      <label>
                        Tipo de importe
                        <select
                          value={mode}
                          onChange={(event) =>
                            setMode(event.target.value as Plan['type'])
                          }
                        >
                          <option value="fixed">Fijo</option>
                          <option value="variable">Variable</option>
                        </select>
                      </label>
                      <label>
                        {mode === 'fixed'
                          ? 'Importe habitual'
                          : 'Previsión opcional'}
                        <input
                          name="estimate"
                          inputMode="decimal"
                          defaultValue={decimal(plan.estimate)}
                          required={mode === 'fixed'}
                        />
                      </label>
                      <label>
                        Aviso previo en días
                        <input
                          type="number"
                          min={0}
                          max={365}
                          name="reminder"
                          defaultValue={plan.reminder ?? ''}
                        />
                        <small>
                          Opcional. El aviso se muestra al consultar Home; no
                          se envían notificaciones.
                        </small>
                      </label>
                      <label>
                        Notas del servicio
                        <textarea
                          name="notes"
                          maxLength={8000}
                          defaultValue={plan.notes}
                        />
                      </label>
                    </fieldset>
                    <Button disabled={saving}>Guardar programación</Button>
                  </form>
                )}
              </details>
            )}
            {!item.cancelled && !item.paid && (
              <Button
                disabled={saving}
                variant="danger"
                onClick={() => {
                  if (
                    window.confirm(
                      '¿Cancelar únicamente este vencimiento? Se conservará en el historial.',
                    )
                  )
                    void action('cancel', {});
                }}
              >
                Cancelar esta factura
              </Button>
            )}
            {error && <Feedback error>{error}</Feedback>}
          </div>
        </Dialog>
      )}
    </>
  );
}
