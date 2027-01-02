import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { InputField } from '@photos/ui/InputField';
import { SearchField } from '@photos/ui/SearchField';
import { SelectField } from '@photos/ui/SelectField';
import { useFormErrors } from '@photos/ui/useFormErrors';
import { type FormEvent, useEffect, useState } from 'react';
import {
  api,
  cents,
  decimal,
  type Item,
  itemCurrency,
  json,
  message,
  minorUnits,
  today,
} from './client';
import { Amount } from './FinancialPrivacy';

type Account = { id: string; name: string; country: string; currency: string };
export function AccountField({
  name,
  label,
  currency,
  initial,
  optional = false,
}: {
  name: string;
  label: string;
  currency?: string;
  initial?: string;
  optional?: boolean;
}) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(initial ?? '');
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    const filters = new URLSearchParams({
      group: 'accounts',
      lookup: query.slice(0, 120),
      ...(currency ? { currency } : {}),
    });
    const timer = setTimeout(() => {
      void api
        .home<{ data: { accounts: Account[] } }>(
          `?${filters}`,
          {},
          request.signal,
        )
        .then(
          (result) => {
            if (request.signal.aborted) return;
            setAccounts(result.data.accounts);
            setError('');
          },
          (failure) => {
            if (!request.signal.aborted) setError(message(failure));
          },
        );
    }, 160);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [currency, query]);
  return (
    <div className="home-fields">
      <SearchField
        name={`search-${name}`}
        label={`Buscar ${label.toLowerCase()}`}
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault();
        }}
      />
      <SelectField
        name={name}
        label={label}
        required={!optional}
        value={selected}
        onChange={(event) => setSelected(event.currentTarget.value)}
      >
        <option value="">{optional ? 'Sin cuenta' : 'Elige una cuenta'}</option>
        {selected && !accounts.some((item) => item.id === selected) && (
          <option value={selected}>Cuenta seleccionada</option>
        )}
        {accounts.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name} · {item.currency}
          </option>
        ))}
      </SelectField>
      {error && <Feedback error>{error}</Feedback>}
    </div>
  );
}

function FinanceForm({
  children,
  submit,
  label = 'Guardar',
}: {
  children: React.ReactNode;
  submit(form: FormData): Promise<void>;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const formErrors = useFormErrors();
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    setBusy(true);
    setError('');
    formErrors.clear();
    try {
      await submit(form);
    } catch (failure) {
      setError(formErrors.show(element, failure) ?? message(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="home-fields" onSubmit={(event) => void save(event)}>
      {children}
      {formErrors.summary}
      {error && <Feedback error>{error}</Feedback>}
      <Button disabled={busy}>{label}</Button>
    </form>
  );
}

const value = (form: FormData, key: string) =>
  String(form.get(key) ?? '').trim();
const optionalAmount = (form: FormData, key: string) =>
  minorUnits(value(form, key) || '0', 'zero');

export function TransferForm({ done }: { done(): void }) {
  const [id] = useState(() => crypto.randomUUID());
  return (
    <FinanceForm
      submit={async (form) => {
        await api.home(
          '/transfers',
          json('POST', {
            id,
            source_id: value(form, 'source_id'),
            destination_id: value(form, 'destination_id'),
            day: value(form, 'day'),
            source_amount: minorUnits(value(form, 'source_amount')),
            destination_amount: minorUnits(value(form, 'destination_amount')),
            fee: optionalAmount(form, 'fee'),
            notes: value(form, 'notes'),
            rate: value(form, 'rate').replace(',', '.') || undefined,
            rate_day: value(form, 'rate_day') || undefined,
          }),
        );
        done();
      }}
    >
      <AccountField name="source_id" label="Cuenta de origen" />
      <AccountField name="destination_id" label="Cuenta de destino" />
      <InputField
        name="day"
        label="Fecha de transferencia"
        type="date"
        defaultValue={today()}
        required
      />
      <InputField
        name="source_amount"
        label="Importe enviado"
        inputMode="decimal"
        required
      />
      <InputField
        name="destination_amount"
        label="Importe recibido"
        inputMode="decimal"
        required
      />
      <InputField
        name="fee"
        label="Comisión en moneda de origen"
        inputMode="decimal"
      />
      <p>
        Para monedas diferentes, indica cuántas unidades de destino recibiste
        por cada unidad de origen.
      </p>
      <InputField name="rate" label="Tasa aplicada" inputMode="decimal" />
      <InputField name="rate_day" label="Fecha de la tasa" type="date" />
      <InputField name="notes" label="Notas" />
    </FinanceForm>
  );
}

export function DebtPayments({
  debt,
  changed,
}: {
  debt: Item;
  changed(): void;
}) {
  const [opened, setOpen] = useState(false);
  const [payments, setPayments] = useState<Item[]>([]);
  const [next, setNext] = useState<number>();
  const [page, setPage] = useState({ offset: 0 });
  const [error, setError] = useState('');
  const [operation, setOperation] = useState<{
    kind: 'new' | 'correct' | 'reverse';
    id: string;
    payment?: Item;
  }>();
  const debtId = debt.id;
  const currency = itemCurrency(debt, 'COP');
  useEffect(() => {
    if (!opened) return;
    const { offset } = page;
    const request = new AbortController();
    const params = new URLSearchParams({
      group: 'debt_payments',
      debt: debtId,
      offset: String(offset),
    });
    void api
      .home<{
        data: { debt_payments: Item[] };
        nextOffsets: { debt_payments?: number };
      }>(`?${params}`, {}, request.signal)
      .then(
        (result) => {
          if (request.signal.aborted) return;
          setPayments((previous) =>
            offset
              ? [...previous, ...result.data.debt_payments]
              : result.data.debt_payments,
          );
          setNext(result.nextOffsets.debt_payments);
          setError('');
        },
        (failure) => {
          if (!request.signal.aborted) setError(message(failure));
        },
      );
    return () => request.abort();
  }, [opened, debtId, page]);
  function start(kind: 'new' | 'correct' | 'reverse', payment?: Item) {
    setOperation({ kind, payment, id: crypto.randomUUID() });
  }
  return (
    <>
      <Button variant="secondary" onClick={() => start('new')}>
        Registrar pago
      </Button>
      <details
        onToggle={(event) => {
          const open = event.currentTarget.open;
          if (open) setPage({ offset: 0 });
          setOpen(open);
        }}
      >
        <summary>Historial de pagos</summary>
        {error && <Feedback error>{error}</Feedback>}
        {payments.map((payment) => (
          <div className="home-section" key={payment.id}>
            <strong>
              {String(payment.day)} ·{' '}
              {payment.reversed ? 'Revertido' : 'Registrado'}
            </strong>
            <span>
              Capital{' '}
              <Amount value={cents(payment.principal)} currency={currency} /> ·
              Interés{' '}
              <Amount value={cents(payment.interest)} currency={currency} /> ·
              Comisión <Amount value={cents(payment.fee)} currency={currency} />
            </span>
            <span>
              {String(payment.actor_name ?? '')}
              {payment.effective_name !== payment.actor_name
                ? ` como ${payment.effective_name ?? ''}`
                : ''}
            </span>
            {!payment.reversed && (
              <div className="home-actions">
                <Button
                  variant="secondary"
                  onClick={() => start('correct', payment)}
                >
                  Corregir pago
                </Button>
                <Button
                  variant="subtle"
                  onClick={() => start('reverse', payment)}
                >
                  Revertir pago
                </Button>
              </div>
            )}
          </div>
        ))}
        {!payments.length && <p>Todavía no hay pagos.</p>}
        {next !== undefined && (
          <Button variant="subtle" onClick={() => setPage({ offset: next })}>
            Cargar más pagos
          </Button>
        )}
      </details>
      {operation && (
        <Dialog
          title={
            operation.kind === 'reverse'
              ? 'Revertir pago'
              : operation.kind === 'correct'
                ? 'Corregir pago'
                : 'Registrar pago de deuda'
          }
          onClose={() => setOperation(undefined)}
        >
          <FinanceForm
            label={
              operation.kind === 'reverse'
                ? 'Confirmar reversión'
                : 'Guardar pago'
            }
            submit={async (form) => {
              const path = operation.payment
                ? (`/debts/${debtId}/payments/${operation.payment.id}/${operation.kind}` as const)
                : (`/debts/${debtId}/payments` as const);
              await api.home(
                path,
                json(
                  'POST',
                  operation.kind === 'reverse'
                    ? {}
                    : {
                        id: operation.id,
                        account_id: value(form, 'account_id'),
                        day: value(form, 'day'),
                        principal: optionalAmount(form, 'principal'),
                        interest: optionalAmount(form, 'interest'),
                        fee: optionalAmount(form, 'fee'),
                        notes: value(form, 'notes'),
                      },
                ),
              );
              setOperation(undefined);
              setPayments([]);
              setNext(undefined);
              setPage({ offset: 0 });
              changed();
            }}
          >
            {operation.kind === 'reverse' ? (
              <p>
                Se devolverá el importe al saldo de la cuenta y se restituirá el
                capital pendiente. El pago seguirá en el historial.
              </p>
            ) : (
              <>
                <p>
                  Capital pendiente{' '}
                  <Amount value={cents(debt.remaining)} currency={currency} />.
                  Registra el capital, los intereses y la comisión por separado.
                </p>
                <AccountField
                  name="account_id"
                  label="Cuenta de pago"
                  currency={currency}
                  initial={
                    typeof operation.payment?.account_id === 'string'
                      ? operation.payment.account_id
                      : undefined
                  }
                />
                <InputField
                  name="day"
                  label="Fecha de pago"
                  type="date"
                  defaultValue={String(operation.payment?.day ?? today())}
                  required
                />
                <InputField
                  name="principal"
                  label="Capital pagado"
                  inputMode="decimal"
                  defaultValue={decimal(operation.payment?.principal)}
                />
                <InputField
                  name="interest"
                  label="Intereses"
                  inputMode="decimal"
                  defaultValue={decimal(operation.payment?.interest)}
                />
                <InputField
                  name="fee"
                  label="Comisión"
                  inputMode="decimal"
                  defaultValue={decimal(operation.payment?.fee)}
                />
                <InputField
                  name="notes"
                  label="Notas"
                  defaultValue={String(operation.payment?.notes ?? '')}
                />
              </>
            )}
          </FinanceForm>
        </Dialog>
      )}
    </>
  );
}
