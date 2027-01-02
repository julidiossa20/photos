import { ApiError } from '@photos/api-client';
import { ingredientQuantity } from '@photos/shared';
import { FieldError } from '@photos/ui/formFeedback';
import { message, minorUnits } from '../../client';
import { prepareRecipeImage } from '../../RecipeImage';
import type { IngredientDraft } from '../pages/recipes/ingredients';
import { fields, type Group } from './recordFields';
export async function readRecordPayload(
  form: FormData,
  group: Group,
  ingredients: IngredientDraft[],
  ingredientRows: string[],
) {
  const change: Record<string, unknown> = {};
  for (const spec of fields[group]) {
    const value = String(form.get(spec.key) ?? '').trim();
    if (spec.type === 'reference') {
      if (value) change[spec.key] = value === 'clear' ? null : value;
    } else if (spec.type === 'check') change[spec.key] = form.has(spec.key);
    else if (spec.type === 'ingredients')
      change.ingredients = ingredients.flatMap(({ rowId, ...entry }) => {
        if (!entry.name.trim()) {
          if (entry.quantity || entry.unit || entry.category)
            throw new FieldError(
              `ingredient-name-${rowId}`,
              'Escribe el nombre del ingrediente.',
            );
          return [];
        }
        try {
          const quantity = ingredientQuantity(entry.quantity ?? '');
          ingredientRows.push(rowId);
          return [{ ...entry, quantity }];
        } catch (failure) {
          throw new FieldError(
            `ingredient-quantity-${rowId}`,
            message(failure),
          );
        }
      });
    else if (spec.type === 'number' || spec.key === 'recurrence')
      change[spec.key] = value ? Number(value) : null;
    else if (spec.type === 'amount' || spec.type === 'opening') {
      try {
        change[spec.key] =
          !value && spec.optional
            ? null
            : minorUnits(
                value,
                spec.type === 'opening' ? 'signed' : 'positive',
              );
      } catch (failure) {
        throw new FieldError(spec.key, message(failure));
      }
    } else if (spec.type === 'month') change[spec.key] = `${value}-01`;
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
    if (file instanceof File && file.size) {
      try {
        change.image = await prepareRecipeImage(file);
      } catch (failure) {
        throw new FieldError('recipe-image', message(failure));
      }
    } else if (
      form.has('remove-recipe-image') ||
      typeof change.picture_id === 'string'
    )
      change.image = null;
  }
  if (group === 'bills' && !form.has('billReceived')) {
    change.amount = null;
    change.received = null;
    change.issued = null;
    change.period = '';
    if (form.has('previous-document')) change.document_id = null;
  }
  return change;
}

export function recordFieldErrors(failure: unknown, ingredientRows: string[]) {
  if (failure instanceof FieldError) return [[failure.field, failure.message]];
  if (!(failure instanceof ApiError)) return [];
  return (failure.issues ?? []).map(({ path, message: detail }) => {
    const [key, index, field] = path;
    if (key === 'ingredients' && typeof index === 'number' && field)
      return [`ingredient-${field}-${ingredientRows[index] ?? index}`, detail];
    return [key === 'image' ? 'recipe-image' : String(key), detail];
  });
}
