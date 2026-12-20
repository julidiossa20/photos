import type { ApplicationId, DocumentPage, MediaCursor } from '@photos/shared';
import { homeCountryFor, homeCurrencies } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { FieldHelp } from '@photos/ui/FieldHelp';
import { InputField } from '@photos/ui/InputField';
import { SearchField } from '@photos/ui/SearchField';
import { SelectField } from '@photos/ui/SelectField';
import { type FormEvent, useEffect, useState } from 'react';
import {
  api,
  countryNames,
  type Data,
  decimal,
  type Item,
  message,
  minorUnits,
  today,
} from './client';
import { AccountField } from './Finance';
import { prepareRecipeImage } from './RecipeImage';

type FieldType =
  | 'text'
  | 'notes'
  | 'date'
  | 'month'
  | 'number'
  | 'amount'
  | 'opening'
  | 'account'
  | 'check'
  | 'choice'
  | 'link'
  | 'ingredients'
  | 'reference'
  | 'quantity'
  | 'tags';
type Field = {
  key: string;
  label: string;
  type?: FieldType;
  optional?: boolean;
  group?: Group;
  choices?: Record<string, string>;
  reference?: 'photos' | 'documents';
  initial?: string;
};
const field = (
  key: string,
  label: string,
  type: FieldType = 'text',
  optional = false,
): Field => ({ key, label, type, optional });
const choice = (
  key: string,
  label: string,
  choices: Record<string, string>,
  optional = false,
): Field => ({ key, label, type: 'choice', choices, optional });
const relation = (
  key: string,
  label: string,
  group: Group,
  optional = false,
): Field => ({ key, label, type: 'link', group, optional });
const reference = (
  key: string,
  label: string,
  application: 'photos' | 'documents',
): Field => ({
  key,
  label,
  type: 'reference',
  reference: application,
  optional: true,
});
export type Group =
  | 'recipes'
  | 'meals'
  | 'shopping_lists'
  | 'shopping_items'
  | 'categories'
  | 'movements'
  | 'bills'
  | 'budgets'
  | 'goals'
  | 'contributions'
  | 'events'
  | 'accounts'
  | 'transfers'
  | 'debts'
  | 'debt_payments';
export const mealSlots = {
  breakfast: 'Desayuno',
  lunch: 'Almuerzo',
  dinner: 'Cena',
  other: 'Otro',
};
export const labels: Record<Group, string> = {
  recipes: 'Recetas',
  meals: 'Comidas',
  shopping_lists: 'Listas',
  shopping_items: 'Productos',
  categories: 'Categorías',
  movements: 'Movimientos',
  bills: 'Facturas',
  budgets: 'Presupuestos',
  goals: 'Metas',
  contributions: 'Aportaciones',
  events: 'Eventos',
  accounts: 'Cuentas',
  transfers: 'Transferencias',
  debts: 'Deudas',
  debt_payments: 'Pagos de deuda',
};
const date = () => field('day', 'Fecha', 'date');
const notes = () => field('notes', 'Notas', 'notes', true);
const category = (optional = true) =>
  relation('category_id', 'Categoría', 'categories', optional);
const amount = () => field('amount', 'Importe', 'amount');
const docs = () =>
  reference('document_id', 'Documento relacionado', 'documents');
const context = [
  choice(
    'currency',
    'Moneda',
    Object.fromEntries(homeCurrencies.map((code) => [code, code])),
  ),
  choice('country', 'País', countryNames),
];
export const fields: Record<Group, Field[]> = {
  recipes: [
    field('name', 'Nombre'),
    field('description', 'Descripción', 'notes', true),
    field('servings', 'Raciones', 'number'),
    field('minutes', 'Minutos de preparación', 'number', true),
    field('category', 'Categoría', 'text', true),
    field('tags', 'Etiquetas', 'tags', true),
    field('ingredients', 'Ingredientes', 'ingredients'),
    field('steps', 'Pasos', 'notes', true),
    notes(),
    reference('picture_id', 'Imagen de Photos', 'photos'),
    field('favorite', 'Favorita', 'check'),
  ],
  meals: [
    field('title', 'Nombre'),
    date(),
    choice('slot', 'Momento', mealSlots),
    relation('recipe_id', 'Receta', 'recipes', true),
    field('servings', 'Raciones', 'number'),
    notes(),
    field('favorite', 'Favorita', 'check'),
  ],
  shopping_lists: [field('name', 'Nombre de la lista')],
  shopping_items: [
    relation('list_id', 'Lista', 'shopping_lists'),
    field('name', 'Producto'),
    field('quantity', 'Cantidad', 'quantity', true),
    field('unit', 'Unidad', 'text', true),
    field('category', 'Sección', 'text', true),
    field('bought', 'Comprado', 'check'),
  ],
  categories: [field('name', 'Nombre')],
  movements: [
    choice('kind', 'Tipo', { expense: 'Gasto', income: 'Ingreso' }),
    field('description', 'Concepto'),
    date(),
    amount(),
    ...context,
    field('account_id', 'Cuenta', 'account', true),
    category(),
    field('method', 'Método de pago', 'text', true),
    notes(),
    docs(),
  ],
  bills: [
    field('name', 'Nombre'),
    field('provider', 'Proveedor', 'text', true),
    category(),
    amount(),
    ...context,
    field('period', 'Periodo', 'text', true),
    field('issued', 'Emisión', 'date', true),
    field('due', 'Vencimiento', 'date'),
    choice(
      'recurrence',
      'Repetición',
      { '1': 'Mensual', '3': 'Trimestral', '12': 'Anual' },
      true,
    ),
    notes(),
    docs(),
  ],
  budgets: [
    field('month', 'Mes', 'month'),
    category(false),
    amount(),
    ...context,
  ],
  goals: [
    field('name', 'Nombre'),
    field('description', 'Descripción', 'notes', true),
    field('target', 'Importe objetivo', 'amount'),
    ...context,
    field('due', 'Fecha objetivo', 'date', true),
    choice('status', 'Estado', {
      active: 'Activa',
      paused: 'Pausada',
      complete: 'Cumplida',
    }),
    choice('icon', 'Icono', {
      favorite: 'Favorito',
      calendar: 'Calendario',
      folder: 'Carpeta',
      tag: 'Etiqueta',
    }),
  ],
  contributions: [
    relation('goal_id', 'Meta', 'goals'),
    choice('kind', 'Operación', {
      deposit: 'Aportación',
      withdrawal: 'Retiro',
    }),
    amount(),
    date(),
    notes(),
  ],
  events: [field('title', 'Nombre'), date(), notes()],
  accounts: [
    field('name', 'Nombre'),
    choice('account_kind', 'Tipo de cuenta', {
      bank: 'Banco',
      cash: 'Efectivo',
      card: 'Tarjeta',
    }),
    ...context,
    field('opening_balance', 'Saldo inicial', 'opening'),
  ],
  debts: [
    field('name', 'Nombre'),
    field('creditor', 'Acreedor'),
    ...context,
    field('principal', 'Capital inicial', 'amount'),
    field('installment', 'Cuota prevista', 'amount', true),
    field('due', 'Próximo vencimiento', 'date', true),
    notes(),
    docs(),
  ],
  transfers: [],
  debt_payments: [],
};

const fieldHelp: Record<string, string> = {
  country:
    'Elige el país al que corresponde la operación para encontrarla luego con el filtro.',
  currency:
    'Elige la moneda del importe original. Home muestra los totales de cada moneda por separado.',
  servings:
    'Indica para cuántas personas son las cantidades. Home ajusta los ingredientes si cambias las raciones al planificar.',
  tags: 'Separa las etiquetas con comas, por ejemplo: rápida, económica, sin horno.',
  minutes: 'Escribe el tiempo aproximado de preparación en minutos.',
  category:
    'Escribe una categoría para encontrar la receta más fácilmente, por ejemplo, Desayunos o Platos principales.',
  recipe_id:
    'Elige una receta guardada en Home. Sus ingredientes se pueden añadir a la lista de compras desde el menú.',
  category_id:
    'Elige una categoría creada en Gastos e ingresos para agrupar operaciones del mismo tipo.',
  recurrence:
    'Al registrar el pago, Home crea el próximo vencimiento según la frecuencia elegida.',
  opening_balance:
    'Escribe el saldo que tenía la cuenta antes de empezar a registrarla en Home. Para una tarjeta con deuda puedes usar un importe negativo.',
  installment:
    'Indica el importe de la próxima cuota acordada con el acreedor, si lo conoces.',
};

type Ingredient = {
  name: string;
  quantity: string | null;
  unit: string;
  category: string;
};
export function recordName(item: Item) {
  return String(item.name ?? item.title ?? item.description ?? '');
}
function LinkField({ spec, current }: { spec: Field; current: unknown }) {
  const [results, setResults] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [cursor, setCursor] = useState<string | undefined>();
  const [extra, setExtra] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: A new search resets accumulated pages.
  useEffect(() => {
    setResults([]);
    setPage(0);
    setCursor(undefined);
    setExtra(false);
  }, [query, spec.reference]);
  useEffect(() => {
    const request = new AbortController();
    const timer = setTimeout(() => {
      const work =
        spec.reference === 'documents'
          ? api
              .documents<DocumentPage>(
                `?${new URLSearchParams({
                  ...(query ? { q: query } : {}),
                  ...(page ? { offset: String(page * 30) } : {}),
                })}`,
                {},
                request.signal,
              )
              .then(({ items, nextOffset }) => {
                setExtra(nextOffset !== null);
                return items.map(({ id, name }) => ({ id, name }));
              })
          : api
              .listMedia(
                page ? (cursor as MediaCursor | undefined) : undefined,
                request.signal,
                'library',
                undefined,
                query ? { q: query } : {},
              )
              .then((result) => {
                const media = result as {
                  items: {
                    id: string;
                    kind: string;
                    title: string | null;
                    originalName: string | null;
                  }[];
                  cursor?: string | null;
                  next?: string | null;
                };
                setCursor(
                  typeof media.cursor === 'string'
                    ? media.cursor
                    : typeof media.next === 'string'
                      ? media.next
                      : undefined,
                );
                setExtra(Boolean(media.cursor ?? media.next));
                return media.items
                  .filter(({ kind }) => kind === 'photo')
                  .map(({ id, title, originalName }) => ({
                    id,
                    name: title ?? originalName ?? 'Imagen',
                  }));
              });
      void work.then(
        (values) => {
          if (!request.signal.aborted) {
            setResults((previous) =>
              page ? [...previous, ...values] : values,
            );
            setError('');
          }
        },
        (failure) => {
          if (!request.signal.aborted) setError(message(failure));
        },
      );
    }, 220);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [query, spec.reference, page, cursor]);
  return (
    <div className="home-fields">
      <FieldHelp
        label={spec.label}
        text={
          spec.reference === 'documents'
            ? 'Busca por nombre y selecciona un archivo guardado en Documents. Las personas que puedan abrirlo seguirán dependiendo de los permisos de esa carpeta.'
            : 'Busca una foto ya guardada en Photos y selecciónala en la lista inferior. La receta guarda el vínculo. Para una foto del plato puedes subirla directamente a Home.'
        }
      />
      <SearchField
        name={`search-${spec.key}`}
        label={
          spec.reference === 'documents'
            ? 'Buscar documentos'
            : 'Buscar imágenes'
        }
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault();
        }}
      />
      <label>
        {spec.label}
        <select name={spec.key} defaultValue="">
          <option value="">
            {current ? 'Mantener vínculo' : 'Sin vínculo'}
          </option>
          <option value="clear">Quitar vínculo</option>
          {results.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {error && <Feedback error>{error}</Feedback>}
      {extra && (
        <Button
          type="button"
          variant="subtle"
          onClick={() => setPage((value) => value + 1)}
        >
          Mostrar más resultados
        </Button>
      )}
    </div>
  );
}
export function RecordForm({
  group,
  item,
  data,
  period,
  currency,
  applications,
  commit,
}: {
  group: Group;
  item?: Partial<Item>;
  data: Data;
  period: string;
  currency: string;
  applications: ApplicationId[];
  commit(change: Record<string, unknown>): Promise<void>;
}) {
  const [ingredients, setIngredients] = useState<Ingredient[]>(() =>
    Array.isArray(item?.ingredients) ? (item.ingredients as Ingredient[]) : [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [photosOpened, setPhotosOpened] = useState(false);
  const [selectedCurrency, setCurrency] = useState(
    String(item?.currency ?? currency),
  );
  function updateIngredient(index: number, change: Partial<Ingredient>) {
    setIngredients((values) =>
      values.map((entry, offset) =>
        index === offset ? { ...entry, ...change } : entry,
      ),
    );
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    setBusy(true);
    try {
      const change: Record<string, unknown> = {};
      for (const spec of fields[group]) {
        const value = String(form.get(spec.key) ?? '').trim();
        if (spec.type === 'reference') {
          if (value) change[spec.key] = value === 'clear' ? null : value;
        } else if (spec.type === 'check') change[spec.key] = form.has(spec.key);
        else if (spec.type === 'ingredients')
          change.ingredients = ingredients
            .filter(({ name }) => name.trim())
            .map((entry) => ({
              ...entry,
              quantity: entry.quantity?.replace(',', '.') || null,
            }));
        else if (spec.type === 'number' || spec.key === 'recurrence')
          change[spec.key] = value ? Number(value) : null;
        else if (spec.type === 'amount')
          change[spec.key] = !value && spec.optional ? null : minorUnits(value);
        else if (spec.type === 'opening')
          change[spec.key] = minorUnits(value, 'signed');
        else if (spec.type === 'month') change[spec.key] = `${value}-01`;
        else if (spec.type === 'tags')
          change[spec.key] = value
            .split(',')
            .map((tag) => tag.trim())
            .filter(Boolean);
        else if (spec.type === 'quantity')
          change[spec.key] = value.replace(',', '.') || null;
        else if (
          spec.type === 'link' ||
          spec.type === 'date' ||
          spec.type === 'account'
        )
          change[spec.key] = value || null;
        else change[spec.key] = value;
      }
      if (group === 'recipes') {
        const file = form.get('recipe-image');
        if (file instanceof File && file.size)
          change.image = await prepareRecipeImage(file);
        else if (
          form.has('remove-recipe-image') ||
          typeof change.picture_id === 'string'
        )
          change.image = null;
      }
      await commit(change);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }
  function renderField(spec: Field) {
    const value =
      item?.[spec.key] ??
      (spec.key === 'currency'
        ? currency
        : spec.key === 'country'
          ? homeCountryFor(currency)
          : undefined);
    if (spec.type === 'account')
      return (
        <AccountField
          key={selectedCurrency}
          name={spec.key}
          label={spec.label}
          currency={selectedCurrency}
          initial={
            item?.currency === selectedCurrency && typeof value === 'string'
              ? value
              : undefined
          }
          optional
        />
      );
    if (spec.type === 'reference')
      return spec.reference && applications.includes(spec.reference) ? (
        <LinkField key={spec.key} spec={spec} current={value} />
      ) : null;
    if (spec.type === 'ingredients')
      return (
        <fieldset key={spec.key} className="home-ingredients">
          <legend>Ingredientes</legend>
          {ingredients.map((entry, index) => (
            <div className="home-ingredient" key={index}>
              <InputField
                name={`ingredient-name-${index}`}
                label="Ingrediente"
                help="Escribe el nombre de lo que vas a usar, por ejemplo, Arroz o Huevo."
                value={entry.name}
                onChange={(event) =>
                  updateIngredient(index, {
                    name: event.currentTarget.value,
                  })
                }
              />
              <InputField
                name={`ingredient-quantity-${index}`}
                label="Cantidad"
                help="Escribe solo el número que usas para todas las raciones, por ejemplo, 320 de arroz. Puedes escribir 0,5 o dejarlo vacío si es al gusto."
                inputMode="decimal"
                value={entry.quantity ?? ''}
                onChange={(event) =>
                  updateIngredient(index, {
                    quantity: event.currentTarget.value || null,
                  })
                }
              />
              <InputField
                name={`ingredient-unit-${index}`}
                label="Unidad"
                help="Indica cómo mides la cantidad. Usa g para gramos, cucharada para aceite o unidad para huevos."
                value={entry.unit}
                onChange={(event) =>
                  updateIngredient(index, {
                    unit: event.currentTarget.value,
                  })
                }
              />
              <InputField
                name={`ingredient-category-${index}`}
                label="Sección"
                help="Indica dónde buscarlo al hacer la compra. Por ejemplo, Despensa para el arroz y Huevos y lácteos para los huevos. Es opcional."
                value={entry.category}
                onChange={(event) =>
                  updateIngredient(index, {
                    category: event.currentTarget.value,
                  })
                }
              />
              <Button
                type="button"
                variant="subtle"
                onClick={() =>
                  setIngredients((items) =>
                    items.filter((_, position) => position !== index),
                  )
                }
              >
                Retirar ingrediente
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              setIngredients((items) => [
                ...items,
                { name: '', quantity: null, unit: '', category: '' },
              ])
            }
          >
            Añadir ingrediente
          </Button>
        </fieldset>
      );
    if (spec.type === 'notes')
      return (
        <label key={spec.key}>
          {spec.label}
          <textarea
            name={spec.key}
            defaultValue={String(value ?? '')}
            maxLength={8000}
          />
        </label>
      );
    if (spec.type === 'check')
      return (
        <label className="home-check" key={spec.key}>
          <input
            name={spec.key}
            type="checkbox"
            defaultChecked={Boolean(value)}
          />{' '}
          {spec.label}
        </label>
      );
    if (spec.type === 'choice' || spec.type === 'link') {
      const options = spec.choices
        ? Object.entries(spec.choices)
        : spec.group
          ? data[spec.group].map((row) => [row.id, recordName(row)])
          : [];
      const initial = spec.key === 'recurrence' ? '' : options[0]?.[0];
      return (
        <SelectField
          key={spec.key}
          label={spec.label}
          help={fieldHelp[spec.key]}
          name={spec.key}
          required={!spec.optional}
          onChange={
            spec.key === 'currency'
              ? (event) => {
                  setCurrency(event.currentTarget.value);
                  if (!item?.id) {
                    const country =
                      event.currentTarget.form?.elements.namedItem('country');
                    if (country instanceof HTMLSelectElement)
                      country.value = homeCountryFor(event.currentTarget.value);
                  }
                }
              : spec.key === 'recipe_id' && !item?.id
                ? (event) => {
                    const recipe = data.recipes.find(
                      (row) => row.id === event.currentTarget.value,
                    );
                    if (!recipe) return;
                    const form = event.currentTarget.form;
                    const title = form?.elements.namedItem('title');
                    const servings = form?.elements.namedItem('servings');
                    if (
                      title instanceof HTMLInputElement &&
                      !title.value.trim()
                    )
                      title.value = recordName(recipe);
                    if (
                      servings instanceof HTMLInputElement &&
                      (!servings.value ||
                        servings.value === String(item?.servings ?? 4))
                    )
                      servings.value = String(recipe.servings ?? 4);
                  }
                : undefined
          }
          defaultValue={String(value ?? (spec.optional ? '' : (initial ?? '')))}
        >
          {spec.optional && <option value="">Ninguna</option>}
          {options.map(([id, text]) => (
            <option key={id} value={id}>
              {text}
            </option>
          ))}
        </SelectField>
      );
    }
    const type =
      spec.type === 'date' || spec.type === 'month' || spec.type === 'number'
        ? spec.type
        : 'text';
    const initial =
      spec.type === 'amount' || spec.type === 'opening'
        ? decimal(value ?? (spec.type === 'opening' ? '0' : undefined))
        : spec.type === 'month'
          ? String(value ?? period).slice(0, 7)
          : spec.type === 'date' && !spec.optional
            ? String(value ?? today())
            : spec.key === 'servings'
              ? String(value ?? 4)
              : spec.type === 'tags' && Array.isArray(value)
                ? value.join(', ')
                : String(value ?? '');
    return (
      <InputField
        key={spec.key}
        name={spec.key}
        label={spec.label}
        help={fieldHelp[spec.key]}
        type={type}
        required={!spec.optional}
        min={type === 'number' ? 0 : undefined}
        inputMode={
          ['amount', 'opening', 'quantity'].includes(spec.type ?? '')
            ? 'decimal'
            : undefined
        }
        defaultValue={initial}
      />
    );
  }
  const recipeBasics = ['name', 'servings'];
  const recipeInstructions = ['ingredients', 'steps'];
  return (
    <form className="home-fields" onSubmit={(event) => void submit(event)}>
      {group === 'recipes' ? (
        <>
          {fields.recipes
            .filter(({ key }) => recipeBasics.includes(key))
            .map(renderField)}
          <details className="home-form-section">
            <summary>Ingredientes y preparación</summary>
            <div className="home-fields">
              <details>
                <summary>Ejemplo de arroz con huevo</summary>
                <p>Para 4 raciones, añade una fila por ingrediente.</p>
                <ul>
                  <li>Arroz · 320 g · Despensa</li>
                  <li>Huevos · 4 unidades · Huevos y lácteos</li>
                  <li>Aceite · 1 cucharada · Despensa</li>
                </ul>
                <p>
                  En Pasos, escribe «Cocina el arroz, fríe los huevos y sirve un
                  huevo por persona». Al planificar para 2 raciones, Home
                  calcula 160 g y 2 huevos para la lista de compras.
                </p>
              </details>
              {fields.recipes
                .filter(({ key }) => recipeInstructions.includes(key))
                .map(renderField)}
            </div>
          </details>
          <details className="home-form-section">
            <summary>Foto de la receta</summary>
            <div className="home-fields">
              {item?.has_image === true && item.id && (
                <>
                  <img
                    className="home-recipe-image"
                    src={api.homeRecipeImageUrl(item.id)}
                    alt="Foto actual de la receta"
                  />
                  <label>
                    <input type="checkbox" name="remove-recipe-image" /> Quitar
                    la foto de Home
                  </label>
                </>
              )}
              <InputField
                name="recipe-image"
                label="Subir una foto a Home"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                help="Elige una foto del plato. Home guarda una copia reducida con la receta y la mantiene separada de Photos."
              />
              {applications.includes('photos') && (
                <details
                  onToggle={(event) => {
                    if (event.currentTarget.open) setPhotosOpened(true);
                  }}
                >
                  <summary>Vincular una foto existente de Photos</summary>
                  {photosOpened &&
                    fields.recipes
                      .filter(({ key }) => key === 'picture_id')
                      .map(renderField)}
                </details>
              )}
            </div>
          </details>
          <details className="home-form-section">
            <summary>Detalles opcionales</summary>
            <div className="home-fields">
              {fields.recipes
                .filter(
                  ({ key }) =>
                    ![
                      ...recipeBasics,
                      ...recipeInstructions,
                      'picture_id',
                    ].includes(key),
                )
                .map(renderField)}
            </div>
          </details>
        </>
      ) : (
        fields[group].map(renderField)
      )}
      {error && <Feedback error>{error}</Feedback>}
      <Button disabled={busy}>Guardar</Button>
    </form>
  );
}
