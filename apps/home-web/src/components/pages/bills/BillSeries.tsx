import {
  billFrequencies,
  homeCountries,
  homeCurrencies,
  nextBillDates,
} from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { StatusBadge } from '@photos/ui/StatusBadge';
import { useFormErrors } from '@photos/ui/useFormErrors';
import { type FormEvent, useContext, useEffect, useState } from 'react';
import {
  api,
  countryNames,
  decimal,
  type Item,
  json,
  message,
  minorUnits,
  today,
} from '../../../client';
import { Amount, FinancialPrivacy } from '../../../FinancialPrivacy';
import { recordName } from '../../../RecordForm';
import {
  billAmountState,
  billPeriodLabel,
  billStatus,
  billStatusLabels,
  billStatusTones,
} from '../../../utils/billStatus';
import { LinkedDocument } from '../../views/LinkedDocument';
import './bills.css';

type Plan = {
  name: string;
  provider: string;
  category_id: string | null;
  country: string;
  currency: string;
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
  expected_amount: string | null;
  amount_type: 'fixed' | 'variable';
  paid: string | null;
  cancelled: boolean;
  customized: boolean;
  received: string | null;
  issued: string | null;
  notes: string;
  country: string;
  currency: string;
  document_id: string | null;
  payment: {
    id: string;
    day: string;
    amount: string;
    method: string;
    account: string | null;
  } | null;
};

function monthName(month: string) {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString('es', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function BillSeries({
  item,
  categories,
  period,
  changed,
  edit,
}: {
  item: Item;
  categories: Item[];
  period: string;
  changed(): void;
  edit(item: Item): void;
}) {
  const plan = item.schedule as Plan | null;
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const formErrors = useFormErrors();
  const [frequency, setFrequency] = useState(plan?.frequency ?? 1);
  const [anchor, setAnchor] = useState(() =>
    plan && plan.anchor >= today() ? plan.anchor : today(),
  );
  const [state, setState] = useState<Plan['state']>(plan?.state ?? 'active');
  const [mode, setMode] = useState<Plan['type']>(plan?.type ?? 'variable');
  const [categoryId, setCategoryId] = useState(
    plan?.category_id ?? String(item.category_id ?? ''),
  );
  const [country, setCountry] = useState(plan?.country ?? String(item.country));
  const [currency, setCurrency] = useState(
    plan?.currency ?? String(item.currency),
  );
  const selectedMonth = period.slice(0, 7);
  const hidden = useContext(FinancialPrivacy);
  const contexts = Array.from(
    new Map(
      entries.map((entry) => [
        `${entry.country}:${entry.currency}`,
        { country: entry.country, currency: entry.currency },
      ]),
    ).values(),
  );
  useEffect(() => {
    if (!plan) return;
    setFrequency(plan.frequency);
    const currentDay = today();
    if (plan.anchor >= currentDay) setAnchor(plan.anchor);
    else setAnchor(currentDay);
    setState(plan.state);
    setMode(plan.type);
    setCategoryId(plan.category_id ?? '');
    setCountry(plan.country);
    setCurrency(plan.currency);
  }, [plan]);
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
  async function action(
    operation: 'schedule' | 'cancel',
    body: unknown,
    form?: HTMLFormElement,
  ) {
    if (saving) return;
    setSaving(true);
    setError('');
    formErrors.clear();
    try {
      await api.home(`/bills/${item.id}/${operation}`, json('POST', body));
      setOpen(false);
      changed();
    } catch (reason) {
      setError(formErrors.show(form ?? null, reason) ?? message(reason));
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
    const form = event.currentTarget;
    const values = new FormData(form);
    const text = (key: string) => String(values.get(key) ?? '').trim();
    try {
      const schedule =
        state === 'active'
          ? {
              name: text('name'),
              provider: text('provider'),
              category_id: categoryId || null,
              country,
              currency,
              frequency,
              anchor,
              type: mode,
              estimate: text('estimate') ? minorUnits(text('estimate')) : null,
              reminder: text('reminder') ? Number(text('reminder')) : null,
              notes: text('notes'),
            }
          : {
              name: plan?.name ?? String(item.name ?? ''),
              provider: plan?.provider ?? String(item.provider ?? ''),
              category_id:
                plan?.category_id ??
                (typeof item.category_id === 'string'
                  ? item.category_id
                  : null),
              country: plan?.country ?? String(item.country ?? 'OTHER'),
              currency: plan?.currency ?? String(item.currency ?? 'COP'),
              frequency: plan?.frequency ?? Number(item.recurrence ?? 1),
              anchor: plan?.anchor ?? String(item.due ?? today()),
              type: plan?.type ?? 'variable',
              estimate:
                plan?.estimate ??
                (typeof item.expected_amount === 'string'
                  ? item.expected_amount
                  : null),
              reminder:
                plan?.reminder ??
                (typeof item.reminder_days === 'number'
                  ? item.reminder_days
                  : null),
              notes: plan?.notes ?? String(item.notes ?? ''),
            };
      void action('schedule', { ...schedule, state }, form);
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
              {String(item.provider || '')} ·{' '}
              {countryNames[country as keyof typeof countryNames] ?? country} ·{' '}
              {currency}
            </p>
            <details open>
              <summary>Facturas por periodo</summary>
              {entries.map((row) => (
                <article key={row.id} className="bill-series__row">
                  <span className="bill-series__when">
                    <strong>{billPeriodLabel(row)}</strong>
                    <small>Vence el {row.due}</small>
                  </span>
                  <span
                    className="bill-series__amount"
                    data-state={billAmountState(row)}
                  >
                    {row.amount ? (
                      <Amount
                        value={BigInt(row.amount)}
                        currency={row.currency}
                      />
                    ) : billAmountState(row) === 'forecast' ? (
                      'Prevista'
                    ) : (
                      'Sin importe'
                    )}
                  </span>
                  <StatusBadge tone={billStatusTones[billStatus(row)]}>
                    {billStatusLabels[billStatus(row)]}
                  </StatusBadge>
                  {row.expected_amount && (
                    <span>
                      {row.amount_type === 'fixed' ? 'Habitual' : 'Estimado'}:{' '}
                      <Amount
                        value={BigInt(row.expected_amount)}
                        currency={row.currency}
                      />
                    </span>
                  )}
                  {row.issued && <span>Emisión: {row.issued}</span>}
                  {row.received && <span>Recibida: {row.received}</span>}
                  {row.paid && (
                    <span>
                      Pagada: {row.paid}
                      {row.payment &&
                        ` · ${row.payment.method || 'Sin método'} · ${row.payment.account ?? 'Sin cuenta'}`}
                    </span>
                  )}
                  {row.document_id && (
                    <LinkedDocument id={row.document_id} eager />
                  )}
                  {row.notes && <span>{row.notes}</span>}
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
            {contexts.map((context) => {
              const matching = entries.filter(
                (entry) =>
                  entry.country === context.country &&
                  entry.currency === context.currency,
              );
              const actual = matching.filter(
                (entry) => !entry.cancelled && entry.amount !== null,
              );
              const totalActual = actual.reduce(
                (total, entry) => total + BigInt(entry.amount ?? '0'),
                0n,
              );
              const average =
                actual.length > 0
                  ? (totalActual + BigInt(Math.floor(actual.length / 2))) /
                    BigInt(actual.length)
                  : null;
              const paidInPeriod = matching.filter(
                (entry) =>
                  entry.paid?.slice(0, 7) === selectedMonth &&
                  entry.amount !== null,
              );
              const periodTotal = paidInPeriod.reduce(
                (total, entry) => total + BigInt(entry.amount ?? '0'),
                0n,
              );
              const byMonth = new Map<string, bigint>();
              for (const entry of matching) {
                if (!entry.paid || !entry.amount) continue;
                const month = entry.paid.slice(0, 7);
                byMonth.set(
                  month,
                  (byMonth.get(month) ?? 0n) + BigInt(entry.amount),
                );
              }
              const trend = [...byMonth]
                .sort(([a], [b]) => a.localeCompare(b))
                .slice(-6);
              let maximum = 0n;
              for (const [, amount] of trend) {
                if (amount > maximum) maximum = amount;
              }
              const upcoming = matching.findLast(
                (entry) =>
                  !entry.paid && !entry.cancelled && entry.due >= today(),
              );
              const latestActual = actual[0];
              return (
                <section
                  className="bill-series__context"
                  key={`${context.country}:${context.currency}`}
                >
                  <h3>
                    {countryNames[
                      context.country as keyof typeof countryNames
                    ] ?? context.country}{' '}
                    · {context.currency}
                  </h3>
                  <p>
                    {upcoming
                      ? `Próximo vencimiento: ${upcoming.due}`
                      : 'Sin próximos vencimientos'}
                  </p>
                  {latestActual?.amount && (
                    <p>
                      Último importe facturado:{' '}
                      <Amount
                        value={BigInt(latestActual.amount)}
                        currency={context.currency}
                      />
                    </p>
                  )}
                  {average !== null && (
                    <p>
                      Promedio de importes reales:{' '}
                      <Amount value={average} currency={context.currency} />
                    </p>
                  )}
                  {paidInPeriod.length > 0 && (
                    <p>
                      Total pagado en {selectedMonth}:{' '}
                      <Amount value={periodTotal} currency={context.currency} />
                    </p>
                  )}
                  {trend.length >= 2 && (
                    <div>
                      <h4>Evolución del gasto pagado</h4>
                      <ol className="bill-series__trend">
                        {trend.map(([month, amount]) => {
                          const width =
                            maximum > 0n
                              ? Number((amount * 10000n) / maximum) / 100
                              : 0;
                          return (
                            <li key={month}>
                              <span>{monthName(month)}</span>
                              <div
                                className="bill-series__bar"
                                aria-hidden="true"
                              >
                                <span
                                  style={{
                                    width: hidden ? '0%' : `${width}%`,
                                  }}
                                />
                              </div>
                              <Amount
                                value={amount}
                                currency={context.currency}
                              />
                            </li>
                          );
                        })}
                      </ol>
                    </div>
                  )}
                </section>
              );
            })}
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
                        name="state"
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
                        Categoría
                        <select
                          name="category_id"
                          value={categoryId}
                          onChange={(event) =>
                            setCategoryId(event.target.value)
                          }
                        >
                          <option value="">Sin categoría</option>
                          {categories.map((category) => (
                            <option key={category.id} value={category.id}>
                              {recordName(category)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        País
                        <select
                          name="country"
                          value={country}
                          onChange={(event) => setCountry(event.target.value)}
                          required
                        >
                          {homeCountries.map((code) => (
                            <option key={code} value={code}>
                              {countryNames[code]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Moneda
                        <select
                          name="currency"
                          value={currency}
                          onChange={(event) => setCurrency(event.target.value)}
                          required
                        >
                          {homeCurrencies.map((code) => (
                            <option key={code} value={code}>
                              {code}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Desde el vencimiento
                        <input
                          type="date"
                          name="anchor"
                          min={today()}
                          value={anchor}
                          required
                          onChange={(event) => setAnchor(event.target.value)}
                        />
                      </label>
                      <label>
                        Frecuencia
                        <select
                          name="frequency"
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
                          name="type"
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
                          Opcional. El aviso se muestra al consultar Home; no se
                          envían notificaciones.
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
            {formErrors.summary}
            {error && <Feedback error>{error}</Feedback>}
          </div>
        </Dialog>
      )}
    </>
  );
}
