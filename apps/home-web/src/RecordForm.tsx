import type { ApplicationId } from '@photos/shared';
import { homeCountryFor, nextBillDates } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { revealField } from '@photos/ui/formFeedback';
import { InputField } from '@photos/ui/InputField';
import { SelectField } from '@photos/ui/SelectField';
import { type FormEvent, useState } from 'react';
import { api, type Data, decimal, type Item, message, today } from './client';
import { IngredientEditor } from './components/pages/recipes/IngredientEditor';
import type { Ingredient } from './components/pages/recipes/ingredients';
import { ServingsPreview } from './components/pages/recipes/ServingsPreview';
import { LinkField } from './components/views/ReferenceField';
import {
  type Field,
  fieldHelp,
  fields,
  type Group,
  storeSections,
} from './components/views/recordFields';
import {
  readRecordPayload,
  recordFieldErrors,
} from './components/views/recordPayload';
import { AccountField } from './Finance';

export {
  fields,
  type Group,
  labels,
  mealSlots,
} from './components/views/recordFields';
export function recordName(item: Item) {
  return String(item.name ?? item.title ?? item.description ?? '');
}
export function RecordForm({
  group,
  item,
  data,
  period,
  currency,
  applications,
  commit,
  onCancel,
}: {
  group: Group;
  item?: Partial<Item>;
  data: Data;
  period: string;
  currency: string;
  applications: ApplicationId[];
  commit(change: Record<string, unknown>): Promise<void>;
  onCancel(): void;
}) {
  const [ingredients, setIngredients] = useState<
    (Ingredient & { rowId: string })[]
  >(() =>
    Array.isArray(item?.ingredients)
      ? (item.ingredients as Ingredient[]).map((entry) => ({
          ...entry,
          rowId: crypto.randomUUID(),
        }))
      : [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [photosOpened, setPhotosOpened] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [recipeServings, setRecipeServings] = useState(
    String(item?.servings ?? 4),
  );
  const [previewServings, setPreviewServings] = useState('2');
  const [due, setDue] = useState(String(item?.due ?? today()));
  const [fixed, setFixed] = useState(item?.amount_type === 'fixed');
  const [received, setReceived] = useState(
    Boolean(
      item?.markReceived ||
        item?.amount ||
        item?.received ||
        item?.issued ||
        item?.document_id ||
        item?.period,
    ),
  );
  const [months, setMonths] = useState(Number(item?.recurrence ?? 0));
  const dates = nextBillDates(
    due,
    months,
    due === item?.due ? Number(item.repeat_day) : undefined,
  );
  const [dirty, setDirty] = useState(false);
  const [selectedCurrency, setCurrency] = useState(
    String(item?.currency ?? currency),
  );
  function updateIngredient(rowId: string, change: Partial<Ingredient>) {
    setIngredients((values) =>
      values.map((entry) =>
        entry.rowId === rowId ? { ...entry, ...change } : entry,
      ),
    );
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const element = event.currentTarget;
    const form = new FormData(element);
    setError('');
    setFieldErrors({});
    setBusy(true);
    const ingredientRows: string[] = [];
    try {
      await commit(
        await readRecordPayload(form, group, ingredients, ingredientRows),
      );
    } catch (failure) {
      const issues = recordFieldErrors(failure, ingredientRows);
      setFieldErrors(Object.fromEntries(issues));
      if (!issues.some(([name]) => revealField(element, name ?? '')))
        setError(message(failure));
    } finally {
      setBusy(false);
    }
  }
  function renderField(spec: Field) {
    if (group === 'bills') {
      if (spec.key === 'recurrence' && item?.id) return null;
      if (
        ['amount', 'received', 'issued', 'period', 'document_id'].includes(
          spec.key,
        ) &&
        !received
      )
        return null;
    }

    const value =
      item?.[spec.key] ??
      (group === 'bills' && spec.key === 'amount' && fixed
        ? item?.expected_amount
        : undefined) ??
      (group === 'bills' && spec.key === 'received' && received && !item?.amount
        ? today()
        : undefined) ??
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
        <IngredientEditor
          key={spec.key}
          ingredients={ingredients}
          fieldErrors={fieldErrors}
          updateIngredient={updateIngredient}
          data={data}
          addIngredient={() => {
            setDirty(true);
            setIngredients((items) => [
              ...items,
              {
                rowId: crypto.randomUUID(),
                name: '',
                quantity: null,
                unit: '',
                category: '',
              },
            ]);
          }}
          removeIngredient={(id) => {
            setDirty(true);
            setIngredients((items) =>
              items.filter(({ rowId }) => rowId !== id),
            );
          }}
        />
      );
    if (spec.key === 'method')
      return (
        <label key={spec.key}>
          {spec.label}
          <input
            name="method"
            maxLength={160}
            list="payment-methods"
            defaultValue={String(value ?? '')}
          />
          <datalist id="payment-methods">
            {Array.from(
              new Set([
                'Efectivo',
                'Tarjeta',
                'Transferencia',
                'Domiciliación',
                ...data.movements
                  .map((entry) => String(entry.method ?? ''))
                  .filter(Boolean),
              ]),
              (method) => (
                <option key={method} value={method} />
              ),
            )}
          </datalist>
        </label>
      );
    if (group === 'shopping_items' && spec.key === 'category') {
      const sections = new Set([
        ...storeSections,
        ...data.shopping_items
          .map((row) => String(row.category ?? ''))
          .filter(Boolean),
      ]);
      return (
        <label key={spec.key}>
          Sección
          <input
            name="category"
            list="shopping-sections"
            defaultValue={String(value ?? '')}
            maxLength={160}
          />
          <datalist id="shopping-sections">
            {Array.from(sections, (section) => (
              <option key={section} value={section} />
            ))}
          </datalist>
          <small>
            Elige una sección o escribe una nueva, por ejemplo, Productos
            locales.
          </small>
        </label>
      );
    }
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
      if (
        spec.key === 'unit' &&
        value &&
        !Object.hasOwn(spec.choices ?? {}, String(value))
      )
        options.push([String(value), `${String(value)} (anterior)`]);
      const initial = spec.key === 'recurrence' ? '' : options[0]?.[0];
      return (
        <SelectField
          key={spec.key}
          label={spec.label}
          help={fieldHelp[spec.key]}
          error={fieldErrors[spec.key]}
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
          {spec.optional && (
            <option value="">
              {spec.key === 'unit'
                ? 'Sin unidad'
                : spec.key === 'recurrence'
                  ? 'Sin repetición'
                  : 'Ninguna'}
            </option>
          )}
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
        label={
          group === 'bills' && spec.key === 'expected_amount' && fixed
            ? 'Importe habitual'
            : group === 'bills' && spec.key === 'due' && months && !item?.id
              ? 'Primer vencimiento'
              : spec.label
        }
        help={fieldHelp[spec.key]}
        error={fieldErrors[spec.key]}
        type={type}
        required={
          !spec.optional ||
          (group === 'bills' && spec.key === 'received' && received) ||
          (group === 'bills' &&
            spec.key === 'expected_amount' &&
            fixed &&
            Boolean(months))
        }
        min={spec.key === 'servings' ? 1 : type === 'number' ? 0 : undefined}
        max={
          spec.key === 'reminder_days'
            ? 365
            : spec.key === 'servings'
              ? 1000
              : spec.key === 'minutes'
                ? 1440
                : undefined
        }
        inputMode={
          ['amount', 'opening', 'quantity'].includes(spec.type ?? '')
            ? 'decimal'
            : undefined
        }
        value={
          group === 'recipes' && spec.key === 'servings'
            ? recipeServings
            : undefined
        }
        onChange={
          group === 'recipes' && spec.key === 'servings'
            ? (event) => setRecipeServings(event.currentTarget.value)
            : undefined
        }
        defaultValue={
          group === 'recipes' && spec.key === 'servings' ? undefined : initial
        }
      />
    );
  }
  const recipeBasics = ['name', 'servings'];
  const recipeInstructions = ['ingredients', 'steps'];
  return (
    <form
      className="home-fields"
      data-unsaved={dirty || undefined}
      onChange={(event) => {
        if (
          !(
            event.target instanceof HTMLInputElement &&
            event.target.name === 'preview-servings'
          )
        )
          setDirty(true);
        if (
          group === 'bills' &&
          event.target instanceof HTMLSelectElement &&
          event.target.name === 'amount_type'
        )
          setFixed(event.target.value === 'fixed');
        if (
          group === 'bills' &&
          event.target instanceof HTMLInputElement &&
          event.target.name === 'due'
        )
          setDue(event.target.value);
        if (
          group === 'bills' &&
          event.target instanceof HTMLSelectElement &&
          event.target.name === 'recurrence'
        )
          setMonths(Number(event.target.value));
      }}
      onInvalid={(event) => {
        if (event.target instanceof HTMLElement)
          for (
            let section = event.target.closest('details');
            section;
            section = section.parentElement?.closest('details') ?? null
          )
            section.open = true;
      }}
      onSubmit={(event) => void submit(event)}
    >
      {group === 'bills' ? (
        <>
          {item?.id && (
            <p>
              Estos cambios solo afectan a esta factura. Para otros periodos
              abre la programación.
            </p>
          )}
          {fields.bills
            .filter(
              (spec) =>
                ![
                  'amount',
                  'issued',
                  'received',
                  'document_id',
                  'period',
                  'notes',
                ].includes(spec.key),
            )
            .map(renderField)}
          <label className="home-check">
            <input
              type="checkbox"
              checked={received}
              name="billReceived"
              onChange={(event) => setReceived(event.target.checked)}
            />{' '}
            Ya recibí la factura
          </label>
          {received && (
            <div className="home-fields" key="received-bill">
              {fields.bills
                .filter((spec) =>
                  [
                    'amount',
                    'issued',
                    'received',
                    'period',
                    'document_id',
                  ].includes(spec.key),
                )
                .map(renderField)}
            </div>
          )}
          {fields.bills.filter((spec) => spec.key === 'notes').map(renderField)}
        </>
      ) : group === 'recipes' ? (
        <>
          {fields.recipes
            .filter(({ key }) => recipeBasics.includes(key))
            .map(renderField)}
          <p>
            Nombre y raciones son obligatorios. Puedes completar lo demás
            después.
          </p>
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
                .filter(({ key }) => key === 'ingredients')
                .map(renderField)}
              <ServingsPreview
                ingredients={ingredients}
                recipeServings={recipeServings}
                previewServings={previewServings}
                setPreviewServings={setPreviewServings}
              />
            </div>
          </details>
          <details className="home-form-section">
            <summary>Pasos de preparación</summary>
            <div className="home-fields">
              <p>Escribe un paso por línea, en el orden en que lo harás.</p>
              {fields.recipes
                .filter(({ key }) => key === 'steps')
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
                error={fieldErrors['recipe-image']}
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
      {group === 'bills' && !item?.id && dates.length > 0 && (
        <p role="status">
          Próximos vencimientos programados: {dates.join(' · ')}
        </p>
      )}
      {error && <Feedback error>{error}</Feedback>}
      <div className="home-form-save">
        <Button
          type="button"
          variant="subtle"
          disabled={busy}
          onClick={() => {
            if (
              !dirty ||
              window.confirm(
                'Hay cambios sin guardar. ¿Quieres cerrar el formulario?',
              )
            )
              onCancel();
          }}
        >
          Cancelar
        </Button>
        <Button disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</Button>
      </div>
    </form>
  );
}
