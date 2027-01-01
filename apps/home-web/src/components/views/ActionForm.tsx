import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { InputField } from '@photos/ui/InputField';
import { useFormErrors } from '@photos/ui/useFormErrors';
import { type FormEvent, useEffect, useState } from 'react';
import { api, type Item, itemCurrency, message, today } from '../../client';
import type { DialogState } from '../../components/views/dialogState';
import { AccountField } from '../../Finance';
import { offset } from '../../utils/homePresentation';
export function ActionForm({
  state,
  submit,
}: {
  state: Exclude<
    DialogState,
    | { kind: 'edit' }
    | { kind: 'remove' }
    | { kind: 'reverse' }
    | { kind: 'history' }
  >;
  submit(value: Record<string, string>): Promise<void>;
}) {
  const id = state.kind === 'pay' ? state.item.id : undefined;
  const [options, setOptions] = useState<Item[]>([]);
  const [existing, setExisting] = useState('');
  const [filter, setFilter] = useState('');
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        void api
          .home<Item[]>(
            `/bills/${id}/expenses?q=${encodeURIComponent(filter.trim())}`,
            {},
            controller.signal,
          )
          .then((rows) => {
            if (!controller.signal.aborted) setOptions(rows);
          })
          .catch((reason) => {
            if (!controller.signal.aborted) setError(message(reason));
          }),
      250,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [id, filter]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const formErrors = useFormErrors();
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form)) as Record<
      string,
      string
    >;
    setBusy(true);
    setError('');
    formErrors.clear();
    try {
      await submit(values);
    } catch (failure) {
      setError(formErrors.show(form, failure) ?? message(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="home-fields" onSubmit={(event) => void send(event)}>
      {state.kind === 'pay' ? (
        <>
          <label>
            Movimiento de gasto
            <select
              name="movement_id"
              value={existing}
              onChange={(event) => setExisting(event.target.value)}
            >
              <option value="">Crear gasto al pagar</option>
              {options.map((row) => (
                <option key={row.id} value={row.id}>
                  {String(row.day)} · {String(row.description)} ·{' '}
                  {String(row.method)}
                </option>
              ))}
            </select>
          </label>
          {!existing && (
            <label>
              Buscar gasto existente
              <input
                type="search"
                maxLength={160}
                value={filter}
                onChange={(event) => {
                  setOptions([]);
                  setFilter(event.target.value);
                }}
              />
              <small>
                Busca por concepto. Solo se ofrecen gastos libres del mismo
                país, moneda e importe.
              </small>
            </label>
          )}
          {existing ? (
            <>
              <p>
                Se utilizarán la cuenta, fecha y método del movimiento. No se
                creará otro gasto.
              </p>
              <input type="hidden" name="day" value={today()} />
            </>
          ) : (
            <>
              <InputField
                name="day"
                label="Fecha de pago"
                type="date"
                defaultValue={today()}
                required
              />
              <InputField name="method" label="Método de pago" />
              <AccountField
                name="account_id"
                label="Cuenta de pago"
                currency={itemCurrency(state.item, 'COP')}
                optional
              />
            </>
          )}
        </>
      ) : (
        <>
          <InputField
            name="start"
            label="Desde"
            type="date"
            defaultValue={today()}
            required
          />
          <InputField
            name="end"
            label="Hasta"
            type="date"
            defaultValue={offset(today(), 6)}
            required
          />
          {state.kind === 'copy' && (
            <InputField
              name="destination"
              label="Copiar desde esta fecha"
              type="date"
              defaultValue={offset(today(), 7)}
              required
            />
          )}
        </>
      )}
      {formErrors.summary}
      {error && <Feedback error>{error}</Feedback>}
      <Button disabled={busy}>Confirmar</Button>
    </form>
  );
}
