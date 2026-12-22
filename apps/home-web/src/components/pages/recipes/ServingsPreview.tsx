import { ingredientQuantity, scaleIngredient } from '@photos/shared';
import { InputField } from '@photos/ui/InputField';
import type { IngredientDraft } from './ingredients';

export function ServingsPreview({
  ingredients,
  recipeServings,
  previewServings,
  setPreviewServings,
}: {
  ingredients: IngredientDraft[];
  recipeServings: string;
  previewServings: string;
  setPreviewServings: (value: string) => void;
}) {
  return (
    <>
      {' '}
      {ingredients.some(({ name }) => name.trim()) && (
        <details>
          <summary>Vista previa por raciones</summary>
          <p>
            Las cantidades originales son para{' '}
            {recipeServings || 'las raciones indicadas'}. Cambia las raciones
            para ver el ajuste de cada ingrediente.
          </p>
          <InputField
            name="preview-servings"
            data-preview-input
            label="Raciones de la vista previa"
            inputMode="numeric"
            maxLength={4}
            value={previewServings}
            onChange={(event) => setPreviewServings(event.currentTarget.value)}
          />
          <ul>
            {ingredients
              .filter(({ name }) => name.trim())
              .map((entry) => {
                let scaled = 'Al gusto';
                try {
                  const amount = ingredientQuantity(entry.quantity ?? '');
                  if (
                    amount &&
                    /^(?:[1-9]\d{0,2}|1000)$/.test(recipeServings) &&
                    /^(?:[1-9]\d{0,2}|1000)$/.test(previewServings)
                  )
                    scaled =
                      `${scaleIngredient(amount, Number(recipeServings), Number(previewServings))} ${entry.unit}`.trim();
                  else if (amount) scaled = 'Indica raciones válidas';
                } catch {
                  scaled = 'Revisa la cantidad';
                }
                return (
                  <li key={entry.rowId}>
                    {entry.name} · {scaled}
                  </li>
                );
              })}
          </ul>
        </details>
      )}
    </>
  );
}
