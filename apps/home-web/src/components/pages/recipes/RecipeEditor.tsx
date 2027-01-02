import { Button } from '@photos/ui/Button';
import { InputField } from '@photos/ui/InputField';
import { type ReactNode, useState } from 'react';
import type { Item } from '../../../client';
import { RecipeImage } from '../../views/RecipePhoto';
import { type Field, fields } from '../../views/recordFields';
import type { IngredientDraft } from './ingredients';
import { ServingsPreview } from './ServingsPreview';
import './recipes.css';

export const recipeSteps = [
  ['basics', 'Información básica'],
  ['ingredients', 'Ingredientes'],
  ['preparation', 'Preparación'],
  ['photo', 'Foto de la receta'],
  ['details', 'Detalles opcionales'],
] as const;
export type RecipeStep = (typeof recipeSteps)[number][0];
const placed: Partial<Record<RecipeStep, string[]>> = {
  basics: ['name', 'servings', 'description'],
  ingredients: ['ingredients'],
  preparation: ['steps'],
  photo: ['picture_id'],
};
const placedKeys = Object.values(placed).flat();
const stepFields = (step: RecipeStep) =>
  fields.recipes.filter(({ key }) =>
    step === 'details'
      ? !placedKeys.includes(key)
      : placed[step]?.includes(key),
  );

/**
 * Guided recipe editor. Every section stays mounted so switching sections
 * never loses what was typed, and the save bar stays in the same place.
 */
export function RecipeEditor({
  step,
  setStep,
  renderField,
  item,
  ingredients,
  recipeServings,
  previewServings,
  setPreviewServings,
  canLinkPhotos,
  imageError,
}: {
  step: RecipeStep;
  setStep(step: RecipeStep): void;
  renderField(spec: Field): ReactNode;
  item?: Partial<Item>;
  ingredients: IngredientDraft[];
  recipeServings: string;
  previewServings: string;
  setPreviewServings(value: string): void;
  canLinkPhotos: boolean;
  imageError?: string;
}) {
  const [photosOpened, setPhotosOpened] = useState(false);
  const position = recipeSteps.findIndex(([key]) => key === step);
  const next = recipeSteps[position + 1];
  function panel(key: RecipeStep, children: ReactNode) {
    return (
      <div
        className="home-recipe-panel"
        data-recipe-step={key}
        id={`recipe-step-${key}`}
        hidden={step !== key}
      >
        {children}
        {next && step === key && (
          <div className="home-recipe-next">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setStep(next[0])}
            >
              Continuar con {next[1].toLowerCase()}
            </Button>
          </div>
        )}
      </div>
    );
  }
  return (
    <>
      <nav className="home-recipe-steps" aria-label="Secciones de la receta">
        <ol>
          {recipeSteps.map(([key, label]) => (
            <li key={key}>
              <button
                type="button"
                aria-controls={`recipe-step-${key}`}
                aria-current={step === key ? 'step' : undefined}
                onClick={() => setStep(key)}
              >
                {label}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      {panel(
        'basics',
        <>
          <p className="home-muted">
            Solo el nombre y las raciones son obligatorios. Puedes guardar ya y
            completar el resto después.
          </p>
          {stepFields('basics').map(renderField)}
        </>,
      )}
      {panel(
        'ingredients',
        <>
          <div className="home-recipe-example">
            Ejemplo para 4 raciones, una fila por ingrediente:
            <ul>
              <li>Arroz · 320 g · Despensa</li>
              <li>Huevos · 4 unidad · Huevos y lácteos</li>
              <li>Aceite · 1 cucharada · Despensa</li>
            </ul>
          </div>
          {stepFields('ingredients').map(renderField)}
          <ServingsPreview
            ingredients={ingredients}
            recipeServings={recipeServings}
            previewServings={previewServings}
            setPreviewServings={setPreviewServings}
          />
        </>,
      )}
      {panel(
        'preparation',
        <>
          <p className="home-muted">
            Escribe un paso por línea, en el orden en que lo harás. Por ejemplo:
            «Cocina el arroz», «Fríe los huevos», «Sirve un huevo por persona».
          </p>
          {stepFields('preparation').map(renderField)}
        </>,
      )}
      {panel(
        'photo',
        <>
          {item?.has_image === true && item.id && (
            <>
              <RecipeImage
                recipe={{ id: item.id, has_image: true }}
                alt="Foto actual de la receta"
              />
              <label className="home-check">
                <input type="checkbox" name="remove-recipe-image" /> Quitar la
                foto de Home
              </label>
            </>
          )}
          <InputField
            name="recipe-image"
            error={imageError}
            label="Subir una foto a Home"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            help="Elige una foto del plato. Home guarda una copia reducida con la receta y la mantiene separada de Photos."
          />
          {canLinkPhotos &&
            (photosOpened ? (
              stepFields('photo').map(renderField)
            ) : (
              <Button
                type="button"
                variant="subtle"
                onClick={() => setPhotosOpened(true)}
              >
                Vincular una foto existente de Photos
              </Button>
            ))}
        </>,
      )}
      {panel('details', stepFields('details').map(renderField))}
    </>
  );
}
