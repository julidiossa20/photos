import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { InputField } from '@photos/ui/InputField';
import { type FormEvent, useState } from 'react';
import { itemCurrency, message, today } from '../../client';
import { AccountField } from '../../Finance';

import { offset } from '../../utils/homePresentation';
import type { DialogState } from '../../components/views/dialogState';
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(
      new FormData(event.currentTarget),
    ) as Record<string, string>;
    setBusy(true);
    setError('');
    try {
      await submit(values);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="home-fields" onSubmit={(event) => void send(event)}>
      {state.kind === 'pay' ? (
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
      {error && <Feedback error>{error}</Feedback>}
      <Button disabled={busy}>Confirmar</Button>
    </form>
  );
}
