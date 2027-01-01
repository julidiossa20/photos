import type { ApplicationId } from '@photos/shared';
import { homeCountryFor, nextBillDates } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { revealField } from '@photos/ui/formFeedback';
import { type FieldIssue, FormErrorSummary } from '@photos/ui/FormField';
import { InputField } from '@photos/ui/InputField';
import { OperationProgress } from '@photos/ui/OperationProgress';
import { SelectField } from '@photos/ui/SelectField';
import { type FormEvent, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { type Data, decimal, type Item, message, today } from './client';
import { IngredientEditor } from './components/pages/recipes/IngredientEditor';
import type { Ingredient } from './components/pages/recipes/ingredients';
import {
  RecipeEditor,
  type RecipeStep,
} from './components/pages/recipes/RecipeEditor';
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
const billSections: [string, string[]][] = [
  ['Servicio', ['name', 'provider', 'category_id', 'currency', 'country']],
  ['Importe', ['amount_type', 'expected_amount']],
  ['Vencimiento y repetición', ['due', 'recurrence', 'reminder_days']],
];
const billReceivedKeys = [
  'amount',
  'received',
  'issued',
  'period',
  'document_id',
];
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
  const [recipeStep, setRecipeStep] = useState<RecipeStep>('basics');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [phase, setPhase] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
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
    const image = form.get('recipe-image');
    const withImage =
      group === 'recipes' && image instanceof File && image.size > 0;
    try {
      if (withImage) setPhase('Preparando la foto…');
      const change = await readRecordPayload(
        form,
        group,
        ingredients,
        ingredientRows,
      );
      if (withImage) setPhase('Guardando la receta y su foto…');
      await commit(change);
    } catch (failure) {
      const issues = recordFieldErrors(failure, ingredientRows);
      setFieldErrors(Object.fromEntries(issues));
      if (!issues.some(([name]) => reveal(element, name ?? '')))
        setError(message(failure));
    } finally {
      setBusy(false);
      setPhase('');
    }
  }
  function issueLabel(key: string) {
    const ingredient = /^ingredient-(name|quantity|unit|category)-(.+)$/.exec(
      key,
    );
    if (ingredient) {
      const position = ingredients.findIndex(
        ({ rowId }) => rowId === ingredient[2],
      );
      return `Ingrediente ${position >= 0 ? position + 1 : ''}`.trim();
    }
    if (key === 'recipe-image') return 'Foto de la receta';
    return fields[group].find((spec) => spec.key === key)?.label ?? key;
  }
  const issues: FieldIssue[] = Object.entries(fieldErrors).map(
    ([field, detail]) => ({ field, label: issueLabel(field), message: detail }),
  );
  function renderField(spec: Field) {
    if (group === 'bills') {
      if (spec.key === 'recurrence' && item?.id) return null;
      if (billReceivedKeys.includes(spec.key) && !received) return null;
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
          moveIngredient={(id, direction) => {
            setDirty(true);
            setIngredients((items) => {
              const from = items.findIndex(({ rowId }) => rowId === id);
              const to = from + direction;
              if (from < 0 || to < 0 || to >= items.length) return items;
              const moved = [...items];
              const [row] = moved.splice(from, 1);
              if (!row) return items;
              moved.splice(to, 0, row);
              return moved;
            });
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
        hint={
          (spec.type === 'amount' || spec.type === 'opening') &&
          fields[group].some((entry) => entry.key === 'currency')
            ? `En ${selectedCurrency}`
            : undefined
        }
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
  /** Shows the recipe section that holds a field before focusing it. */
  function reveal(form: HTMLFormElement, name: string) {
    const control = form.elements.namedItem(name);
    const section =
      control instanceof HTMLElement
        ? control.closest<HTMLElement>('[data-recipe-step]')?.dataset.recipeStep
        : undefined;
    if (section && section !== recipeStep)
      flushSync(() => setRecipeStep(section as RecipeStep));
    return revealField(form, name);
  }
  return (
    <form
      ref={formRef}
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
        const first = event.currentTarget.querySelector<HTMLElement>(
          '[data-recipe-step] :invalid',
        );
        const section =
          first?.closest<HTMLElement>('[data-recipe-step]')?.dataset.recipeStep;
        if (section && section !== recipeStep)
          flushSync(() => setRecipeStep(section as RecipeStep));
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
          {billSections.map(([title, keys]) => (
            <fieldset className="home-form-group" key={title}>
              <legend>{title}</legend>
              {fields.bills
                .filter((spec) => keys.includes(spec.key))
                .map(renderField)}
            </fieldset>
          ))}
          <fieldset className="home-form-group">
            <legend>Factura recibida</legend>
            <label className="home-check">
              <input
                type="checkbox"
                checked={received}
                name="billReceived"
                onChange={(event) => setReceived(event.target.checked)}
              />{' '}
              Ya recibí la factura
            </label>
            {received ? (
              <div className="home-fields" key="received-bill">
                {fields.bills
                  .filter((spec) => billReceivedKeys.includes(spec.key))
                  .map(renderField)}
              </div>
            ) : (
              <p className="home-muted">
                Márcalo cuando llegue la factura para registrar el importe real
                y adjuntar el documento.
              </p>
            )}
          </fieldset>
          {fields.bills.filter((spec) => spec.key === 'notes').map(renderField)}
        </>
      ) : group === 'recipes' ? (
        <RecipeEditor
          step={recipeStep}
          setStep={setRecipeStep}
          renderField={renderField}
          item={item}
          ingredients={ingredients}
          recipeServings={recipeServings}
          previewServings={previewServings}
          setPreviewServings={setPreviewServings}
          canLinkPhotos={applications.includes('photos')}
          imageError={fieldErrors['recipe-image']}
        />
      ) : (
        fields[group].map(renderField)
      )}
      {group === 'bills' && !item?.id && dates.length > 0 && (
        <p role="status">
          Próximos vencimientos programados: {dates.join(' · ')}
        </p>
      )}
      {issues.length > 1 && (
        <FormErrorSummary
          issues={issues}
          onSelect={({ field }) => {
            if (formRef.current) reveal(formRef.current, field);
          }}
        />
      )}
      {phase && (
        <OperationProgress
          operation={{
            id: 'recipe-image',
            name: 'Foto de la receta',
            icon: 'photos',
            status: 'running',
            detail: phase,
          }}
        />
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
