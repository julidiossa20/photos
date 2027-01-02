import { Button } from '@photos/ui/Button';
import { EmptyState } from '@photos/ui/EmptyState';
import { Feedback } from '@photos/ui/Feedback';
import { InputField } from '@photos/ui/InputField';
import { SelectField } from '@photos/ui/SelectField';
import { type FormEvent, useEffect, useState } from 'react';
import { api, type Item, json, message, today } from '../../../client';
import { recordName } from '../../../RecordForm';
import { type MealView, rangeLabel } from '../../../utils/periods';
import { quantityInput } from '../../../utils/shoppingMerge';
import { type PeriodChoice, PeriodFields, resolvePeriod } from './PeriodFields';

type Ingredient = {
  key: string;
  name: string;
  quantity: string | null;
  unit: string;
  category: string;
  meals: number;
};
type Row = Ingredient & { include: boolean; amount: string };
type Preview = { items: Ingredient[]; unplanned: number };
type Result = { added: number; updated: number; skipped: number };
const products = (count: number) =>
  count === 1 ? '1 producto' : `${count} productos`;

/**
 * Builds a shopping list from the planned meals of a period: the ingredients
 * are reviewed first and only the confirmed ones reach the chosen list.
 */
export function MealShopping({
  lists,
  list,
  view = 'week',
  anchor = today(),
  onCancel,
  onDone,
}: {
  lists: Item[];
  list?: Item;
  view?: MealView;
  anchor?: string;
  onCancel(): void;
  onDone(notice: string, listId: string): void;
}) {
  const [choice, setChoice] = useState<PeriodChoice>(view);
  const [custom, setCustom] = useState({ start: anchor, end: anchor });
  const [rows, setRows] = useState<Row[]>();
  const [unplanned, setUnplanned] = useState(0);
  const [target, setTarget] = useState(list?.id ?? lists[0]?.id ?? 'new');
  const [invalid, setInvalid] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const resolved = resolvePeriod(choice, anchor, custom);
  const period = resolved.period;
  const [listName, setListName] = useState('');
  const suggestedName = period
    ? `Compras · ${rangeLabel(period).toLowerCase()}`.slice(0, 160)
    : 'Compras';
  const key = JSON.stringify(period ?? null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` summarises the period.
  useEffect(() => {
    setRows(undefined);
    setInvalid('');
    if (!period) return;
    const controller = new AbortController();
    void api
      .home<Preview>(
        '/meals/shopping',
        json('POST', { start: period.start, end: period.end }),
        controller.signal,
      )
      .then(
        (value) => {
          if (controller.signal.aborted) return;
          setRows(
            value.items.map((item) => ({
              ...item,
              include: true,
              amount: (item.quantity ?? '').replace('.', ','),
            })),
          );
          setUnplanned(value.unplanned);
          setError('');
        },
        (failure) => {
          if (!controller.signal.aborted) setError(message(failure));
        },
      );
    return () => controller.abort();
  }, [key]);

  const chosen = rows?.filter((row) => row.include) ?? [];
  function update(key: string, change: Partial<Row>) {
    setRows((values) =>
      values?.map((row) => (row.key === key ? { ...row, ...change } : row)),
    );
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !period || !chosen.length) return;
    const items = [];
    for (const [index, row] of (rows ?? []).entries()) {
      if (!row.include) continue;
      const quantity = quantityInput(row.amount);
      if (quantity === undefined) {
        setInvalid(row.key);
        document.getElementById(`shopping-amount-${index}`)?.focus();
        return;
      }
      items.push({
        name: row.name,
        quantity,
        unit: row.unit,
        category: row.category,
      });
    }
    setInvalid('');
    setBusy(true);
    setError('');
    try {
      const id =
        target === 'new'
          ? (
              await api.home<{ id: string }>(
                '/shopping_lists',
                json('POST', { name: listName.trim() || suggestedName }),
              )
            ).id
          : target;
      const result = await api.home<Result>(
        `/shopping_lists/${id}/from-meals`,
        json('POST', { start: period.start, end: period.end, items }),
      );
      onDone(
        [
          result.added ? `Se añadieron ${products(result.added)}.` : '',
          result.updated
            ? `Se actualizaron ${products(result.updated)} de una generación anterior.`
            : '',
          result.skipped
            ? `${products(result.skipped)} ya estaban comprados y no cambiaron.`
            : '',
        ]
          .filter(Boolean)
          .join(' ') || 'La lista ya estaba al día.',
        id,
      );
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="home-fields"
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      <PeriodFields
        label="Comidas planificadas"
        anchor={anchor}
        choice={choice}
        custom={custom}
        setChoice={setChoice}
        setCustom={setCustom}
        error={resolved.error}
      />
      {period &&
        (!rows ? (
          <p role="status" className="home-muted">
            Calculando los ingredientes…
          </p>
        ) : rows.length === 0 ? (
          <EmptyState
            title="No hay ingredientes que añadir"
            description={
              unplanned
                ? 'Las comidas de este periodo no tienen receta. Elige una receta al planificarlas para calcular sus ingredientes.'
                : 'No hay comidas con receta en este periodo. Planifica el menú y vuelve a intentarlo.'
            }
          />
        ) : (
          <fieldset className="home-form-group">
            <legend>Revisa los ingredientes</legend>
            <p className="home-muted">
              Las cantidades se ajustan a las raciones planificadas. Desmarca lo
              que ya tienes en casa.
              {unplanned
                ? ` ${unplanned === 1 ? 'Una comida no tiene' : `${unplanned} comidas no tienen`} receta y no suma ingredientes.`
                : ''}
            </p>
            <ul className="home-shopping-review">
              {rows.map((row, index) => (
                <li key={row.key} data-excluded={!row.include || undefined}>
                  <label className="home-check">
                    <input
                      type="checkbox"
                      checked={row.include}
                      onChange={(event) =>
                        update(row.key, {
                          include: event.currentTarget.checked,
                        })
                      }
                    />{' '}
                    <span>
                      <strong>{row.name}</strong>
                      <small>
                        {[
                          row.category,
                          row.meals === 1 ? '1 comida' : `${row.meals} comidas`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </span>
                  </label>
                  <div>
                    <InputField
                      id={`shopping-amount-${index}`}
                      name={`amount-${index}`}
                      label={`Cantidad${row.unit ? ` (${row.unit})` : ''}`}
                      inputMode="decimal"
                      disabled={!row.include}
                      value={row.amount}
                      placeholder="Sin cantidad"
                      error={
                        invalid === row.key
                          ? 'Escribe un número con hasta tres decimales.'
                          : undefined
                      }
                      onChange={(event) =>
                        update(row.key, { amount: event.currentTarget.value })
                      }
                    />
                  </div>
                </li>
              ))}
            </ul>
          </fieldset>
        ))}
      {rows && rows.length > 0 && (
        <fieldset className="home-form-group">
          <legend>Lista de destino</legend>
          <SelectField
            label="Añadir a"
            value={target}
            onChange={(event) => setTarget(event.currentTarget.value)}
          >
            {lists.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {recordName(entry)}
              </option>
            ))}
            <option value="new">Una lista nueva</option>
          </SelectField>
          {target === 'new' && (
            <InputField
              name="list-name"
              label="Nombre de la nueva lista"
              maxLength={160}
              value={listName}
              placeholder={suggestedName}
              hint="Opcional. Si lo dejas vacío se usa el periodo."
              onChange={(event) => setListName(event.currentTarget.value)}
            />
          )}
          <p className="home-muted">
            Si ya generaste este periodo, se actualizan esos productos en lugar
            de repetirlos. Lo que añadiste a mano o ya compraste no cambia.
          </p>
        </fieldset>
      )}
      {error && <Feedback error>{error}</Feedback>}
      <div className="home-form-save">
        <Button type="button" variant="subtle" onClick={onCancel}>
          Cancelar
        </Button>
        <Button disabled={busy || !chosen.length}>
          {busy
            ? 'Añadiendo…'
            : chosen.length
              ? `Añadir ${products(chosen.length)}`
              : 'Añadir a la lista'}
        </Button>
      </div>
    </form>
  );
}
