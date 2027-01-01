import { ingredientUnits } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { ContextMenu } from '@photos/ui/ContextMenu';
import { EmptyState } from '@photos/ui/EmptyState';
import { Icon } from '@photos/ui/Icon';
import { InputField } from '@photos/ui/InputField';
import { ProgressBar } from '@photos/ui/ProgressBar';
import { SelectField } from '@photos/ui/SelectField';
import { type FormEvent, useState } from 'react';
import { type Item, json } from '../../../client';
import { type Group, recordName } from '../../../RecordForm';
import { text } from '../../../utils/homePresentation';
import {
  mergeAmounts,
  quantityInput,
  sameProduct,
} from '../../../utils/shoppingMerge';
import type { DialogState } from '../../views/dialogState';
import { storeSections } from '../../views/recordFields';
import './shopping.css';

type Draft = { name: string; quantity: string; unit: string; category: string };
type Proposal = {
  item: Item;
  merged: { quantity: string | null; unit: string };
  draft: Draft;
  quantity: string | null;
};
const emptyDraft: Draft = { name: '', quantity: '', unit: '', category: '' };
const amount = (item: Item) =>
  [
    item.quantity === null || item.quantity === undefined
      ? ''
      : String(item.quantity).replace('.', ','),
    text(item.unit),
  ]
    .filter(Boolean)
    .join(' ');
const body = (item: Item, changes: Partial<Item>) => ({
  list_id: item.list_id,
  name: item.name,
  quantity: item.quantity === null ? null : String(item.quantity),
  unit: item.unit ?? '',
  category: item.category ?? '',
  bought: Boolean(item.bought),
  ...changes,
});

/** Shopping lists with quick capture, grouped aisles and safe merging of repeated products. */
export function ShoppingView({
  lists,
  items,
  selectedList,
  setList,
  locked,
  hasMore,
  more,
  edit,
  quick,
  setDialog,
}: {
  lists: Item[];
  items: Item[];
  selectedList?: Item;
  setList(id: string): void;
  locked: boolean;
  hasMore: boolean;
  more(): void;
  edit(group: Group, item?: Partial<Item>): void;
  quick(path: `/${string}`, options: RequestInit): Promise<boolean>;
  setDialog(dialog: DialogState): void;
}) {
  const [draft, setDraft] = useState(emptyDraft);
  const [invalid, setInvalid] = useState('');
  const [proposal, setProposal] = useState<Proposal>();
  const pending = items.filter((item) => !item.bought);
  const bought = items.filter((item) => item.bought);
  const categories = [
    ...new Set([
      ...items.map((item) => text(item.category)).filter(Boolean),
      ...storeSections,
    ]),
  ];
  const aisles = [...new Set(pending.map((item) => text(item.category)))].sort(
    (left, right) =>
      !left ? 1 : !right ? -1 : left.localeCompare(right, 'es'),
  );
  async function create(value: Draft, quantity: string | null) {
    if (!selectedList) return;
    const saved = await quick(
      '/shopping_items',
      json('POST', {
        list_id: selectedList.id,
        name: value.name.trim(),
        quantity,
        unit: value.unit,
        category: value.category.trim(),
        bought: false,
      }),
    );
    if (!saved) return;
    setDraft(emptyDraft);
    setProposal(undefined);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const quantity = quantityInput(draft.quantity);
    if (!draft.name.trim()) return setInvalid('Escribe qué necesitas comprar.');
    if (quantity === undefined)
      return setInvalid(
        'Escribe la cantidad con números, por ejemplo 2 o 0,5 (hasta tres decimales).',
      );
    setInvalid('');
    const match = pending.find((item) => sameProduct(item.name, draft.name));
    const merged =
      match &&
      mergeAmounts(match, { quantity, unit: draft.unit || match.unit });
    if (match && merged)
      return setProposal({ item: match, merged, draft, quantity });
    void create(draft, quantity);
  }
  function toggle(item: Item) {
    void quick(
      `/shopping_items/${item.id}`,
      json('PATCH', body(item, { bought: !item.bought })),
    );
  }
  function row(item: Item) {
    return (
      <li key={item.id} className="home-shop-item" data-bought={!!item.bought}>
        <label>
          <input
            type="checkbox"
            checked={Boolean(item.bought)}
            disabled={locked}
            onChange={() => toggle(item)}
          />
          <span>
            <strong>{recordName(item)}</strong>
            {amount(item) && <small>{amount(item)}</small>}
          </span>
        </label>
        <ContextMenu
          label={`Acciones de ${recordName(item)}`}
          actions={[
            {
              label: 'Editar',
              icon: 'edit',
              onSelect: () => edit('shopping_items', item),
            },
            {
              label: 'Retirar',
              icon: 'trash',
              danger: true,
              onSelect: () =>
                setDialog({ kind: 'remove', group: 'shopping_items', item }),
            },
          ]}
        />
      </li>
    );
  }
  return (
    <div className="home-shopping">
      <section className="home-shop-lists" aria-label="Listas de compra">
        <header>
          <h2>Listas</h2>
          <Button variant="secondary" onClick={() => edit('shopping_lists')}>
            <Icon name="plus" />
            Nueva lista
          </Button>
        </header>
        {lists.length === 0 ? (
          <EmptyState
            title="Todavía no tienes listas"
            description="Crea una lista para empezar a anotar lo que necesitas."
          />
        ) : (
          <ul>
            {lists.map((list) => (
              <li
                key={list.id}
                data-selected={list.id === selectedList?.id || undefined}
              >
                <button
                  type="button"
                  aria-current={list.id === selectedList?.id || undefined}
                  onClick={() => setList(list.id)}
                >
                  <Icon name="check" />
                  <span>
                    <strong>{recordName(list)}</strong>
                    {list.id === selectedList?.id && (
                      <small>
                        {pending.length
                          ? `${pending.length} pendientes`
                          : 'Nada pendiente'}
                      </small>
                    )}
                  </span>
                </button>
                <ContextMenu
                  label={`Acciones de ${recordName(list)}`}
                  actions={[
                    {
                      label: 'Duplicar',
                      icon: 'copy',
                      disabled: locked,
                      onSelect: () =>
                        void quick(
                          `/shopping_lists/${list.id}/copy`,
                          json('POST', {}),
                        ),
                    },
                    {
                      label: 'Cambiar nombre',
                      icon: 'edit',
                      onSelect: () => edit('shopping_lists', list),
                    },
                    {
                      label: 'Retirar',
                      icon: 'trash',
                      danger: true,
                      onSelect: () =>
                        setDialog({
                          kind: 'remove',
                          group: 'shopping_lists',
                          item: list,
                        }),
                    },
                  ]}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
      {selectedList && (
        <section
          className="home-shop-detail"
          aria-label={`Lista ${recordName(selectedList)}`}
        >
          <header>
            <div>
              <h2>{recordName(selectedList)}</h2>
              <p className="home-muted">
                {items.length
                  ? `${bought.length} de ${items.length} comprados`
                  : 'Lista vacía'}
              </p>
            </div>
            <Button
              variant="secondary"
              onClick={() =>
                setDialog({ kind: 'generate', list: selectedList })
              }
            >
              Generar desde menús
            </Button>
          </header>
          {items.length > 0 && (
            <ProgressBar
              value={bought.length}
              max={items.length}
              label="Productos comprados"
            />
          )}
          <form className="home-shop-add" onSubmit={submit} noValidate>
            <InputField
              label="Producto"
              name="name"
              value={draft.name}
              maxLength={160}
              autoComplete="off"
              onChange={(event) =>
                setDraft({ ...draft, name: event.currentTarget.value })
              }
            />
            <InputField
              label="Cantidad"
              name="quantity"
              inputMode="decimal"
              hint="Opcional."
              value={draft.quantity}
              onChange={(event) =>
                setDraft({ ...draft, quantity: event.currentTarget.value })
              }
            />
            <SelectField
              label="Unidad"
              name="unit"
              value={draft.unit}
              onChange={(event) =>
                setDraft({ ...draft, unit: event.currentTarget.value })
              }
            >
              <option value="">Sin unidad</option>
              {ingredientUnits.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </SelectField>
            <InputField
              label="Sección"
              name="category"
              list="home-shop-sections"
              hint="Opcional."
              maxLength={160}
              value={draft.category}
              onChange={(event) =>
                setDraft({ ...draft, category: event.currentTarget.value })
              }
            />
            <datalist id="home-shop-sections">
              {categories.map((value) => (
                <option key={value} value={value} />
              ))}
            </datalist>
            <Button type="submit" disabled={locked}>
              <Icon name="plus" />
              Añadir
            </Button>
            {invalid && (
              <p className="home-shop-error" role="alert">
                {invalid}
              </p>
            )}
          </form>
          {proposal && (
            <div className="home-shop-merge" role="status">
              <p>
                <strong>{recordName(proposal.item)}</strong> ya está pendiente
                {amount(proposal.item) ? ` (${amount(proposal.item)})` : ''}.
                ¿Quieres sumarlo?
                {proposal.merged.quantity !== null &&
                  ` Quedará en ${proposal.merged.quantity.replace('.', ',')} ${proposal.merged.unit}.`}
              </p>
              <div className="home-actions">
                <Button
                  disabled={locked}
                  onClick={() => {
                    void quick(
                      `/shopping_items/${proposal.item.id}`,
                      json('PATCH', body(proposal.item, proposal.merged)),
                    ).then((saved) => {
                      if (!saved) return;
                      setDraft(emptyDraft);
                      setProposal(undefined);
                    });
                  }}
                >
                  Sumar a la existente
                </Button>
                <Button
                  variant="secondary"
                  disabled={locked}
                  onClick={() => void create(proposal.draft, proposal.quantity)}
                >
                  Añadir por separado
                </Button>
                <Button variant="subtle" onClick={() => setProposal(undefined)}>
                  Cancelar
                </Button>
              </div>
            </div>
          )}
          {items.length === 0 && (
            <EmptyState
              title="La lista está vacía"
              description="Añade productos arriba o genera la lista desde los menús planificados."
            />
          )}
          {aisles.map((aisle) => (
            <section key={aisle || 'none'} className="home-shop-aisle">
              <h3>{aisle || 'Sin sección'}</h3>
              <ul>
                {pending
                  .filter((item) => text(item.category) === aisle)
                  .map(row)}
              </ul>
            </section>
          ))}
          {bought.length > 0 && (
            <details className="home-shop-aisle home-shop-bought">
              <summary>Comprados ({bought.length})</summary>
              <ul>{bought.map(row)}</ul>
            </details>
          )}
          {hasMore && (
            <Button variant="secondary" disabled={locked} onClick={more}>
              Cargar más productos
            </Button>
          )}
        </section>
      )}
    </div>
  );
}
