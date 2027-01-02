import { InputField } from '@photos/ui/InputField';
import { type ReactNode, useState } from 'react';
import type { Data, Item } from '../../../client';
import { text } from '../../../utils/homePresentation';
import { type Field, fields } from '../../views/recordFields';
import './meals.css';

const spec = (key: string) =>
  fields.meals.find((entry) => entry.key === key) as Field;

/**
 * Meal form: the recipe names the meal, the free name only appears without a
 * recipe (or when an older record kept its own name) and «Otro» accepts a label.
 */
export function MealFields({
  item,
  data,
  errors,
  renderField,
}: {
  item?: Partial<Item>;
  data: Data;
  errors: Record<string, string>;
  renderField(spec: Field): ReactNode;
}) {
  const [recipeId, setRecipeId] = useState(text(item?.recipe_id));
  const [slot, setSlot] = useState(text(item?.slot) || 'breakfast');
  const saved = text(item?.title).trim();
  const originalRecipe = data.recipes.find(({ id }) => id === item?.recipe_id);
  // Older records may keep a name that differs from their recipe; it stays editable.
  const customName = Boolean(
    saved && saved !== text(originalRecipe?.name).trim(),
  );
  return (
    <div
      className="home-meal-fields"
      onChange={(event) => {
        const target = event.target;
        if (!(target instanceof HTMLSelectElement)) return;
        if (target.name === 'slot') setSlot(target.value);
        if (target.name === 'recipe_id') setRecipeId(target.value);
      }}
    >
      {renderField(spec('day'))}
      {renderField(spec('slot'))}
      {slot === 'other' && (
        <InputField
          name="slot_label"
          label="¿Qué momento?"
          hint="Opcional. Por ejemplo, Picnic o Antes del partido."
          maxLength={60}
          defaultValue={text(item?.slot_label)}
          error={errors.slot_label}
        />
      )}
      {renderField(spec('recipe_id'))}
      {!recipeId ? (
        <InputField
          name="title"
          label="¿Qué vamos a comer?"
          hint="Opcional. Si lo dejas vacío, se mostrará el momento del día."
          maxLength={160}
          defaultValue={recipeId === text(item?.recipe_id) ? saved : ''}
          error={errors.title}
        />
      ) : customName && recipeId === text(item?.recipe_id) ? (
        <InputField
          name="title"
          label="Nombre en el menú"
          hint="Opcional. Déjalo vacío para usar el nombre de la receta."
          maxLength={160}
          defaultValue={saved}
          error={errors.title}
        />
      ) : (
        <input type="hidden" name="title" value="" />
      )}
      {renderField(spec('servings'))}
      {renderField(spec('notes'))}
      {renderField(spec('favorite'))}
    </div>
  );
}
