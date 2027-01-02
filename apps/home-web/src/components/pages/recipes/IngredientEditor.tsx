import { ingredientUnits } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Icon } from '@photos/ui/Icon';
import { IconButton } from '@photos/ui/IconButton';
import { InputField } from '@photos/ui/InputField';
import { SelectField } from '@photos/ui/SelectField';
import type { Data } from '../../../client';
import type { Ingredient, IngredientDraft } from './ingredients';

export function IngredientEditor({
  ingredients,
  fieldErrors,
  updateIngredient,
  data,
  addIngredient,
  removeIngredient,
  moveIngredient,
}: {
  ingredients: IngredientDraft[];
  fieldErrors: Record<string, string>;
  updateIngredient: (id: string, change: Partial<Ingredient>) => void;
  data: Data;
  addIngredient: () => void;
  removeIngredient: (id: string) => void;
  moveIngredient?: (id: string, direction: -1 | 1) => void;
}) {
  return (
    <fieldset className="home-ingredients">
      <legend>
        Ingredientes{ingredients.length ? ` · ${ingredients.length}` : ''}
      </legend>
      {ingredients.map((entry, index) => (
        <div className="home-ingredient" key={entry.rowId}>
          <header className="home-ingredient-head">
            <span>{index + 1}</span>
            <div className="home-ingredient-actions">
              {moveIngredient && ingredients.length > 1 && (
                <>
                  <IconButton
                    icon="up"
                    label={`Subir ${entry.name.trim() || 'ingrediente'}`}
                    disabled={index === 0}
                    onClick={() => moveIngredient(entry.rowId, -1)}
                  />
                  <IconButton
                    icon="down"
                    label={`Bajar ${entry.name.trim() || 'ingrediente'}`}
                    disabled={index === ingredients.length - 1}
                    onClick={() => moveIngredient(entry.rowId, 1)}
                  />
                </>
              )}
              <IconButton
                icon="trash"
                label="Retirar ingrediente"
                onClick={() => removeIngredient(entry.rowId)}
              />
            </div>
          </header>
          <InputField
            name={`ingredient-name-${entry.rowId}`}
            label="Ingrediente"
            error={fieldErrors[`ingredient-name-${entry.rowId}`]}
            list="recipe-ingredient-suggestions"
            help="Escribe el nombre de lo que vas a usar, por ejemplo, Arroz o Huevo."
            value={entry.name}
            onChange={(event) =>
              updateIngredient(entry.rowId, {
                name: event.currentTarget.value,
              })
            }
          />
          <InputField
            name={`ingredient-quantity-${entry.rowId}`}
            label="Cantidad"
            error={fieldErrors[`ingredient-quantity-${entry.rowId}`]}
            help="Escribe solo el número que usas para todas las raciones, por ejemplo, 320 de arroz. Puedes escribir 0,5 o dejarlo vacío si es al gusto."
            inputMode="decimal"
            value={entry.quantity ?? ''}
            onChange={(event) =>
              updateIngredient(entry.rowId, {
                quantity: event.currentTarget.value || null,
              })
            }
          />
          <SelectField
            name={`ingredient-unit-${entry.rowId}`}
            label="Unidad"
            error={fieldErrors[`ingredient-unit-${entry.rowId}`]}
            help="Indica cómo mides la cantidad. Usa g para gramos, cucharada para aceite o unidad para huevos."
            value={entry.unit}
            onChange={(event) =>
              updateIngredient(entry.rowId, {
                unit: event.currentTarget.value,
              })
            }
          >
            <option value="">Sin unidad</option>
            {entry.unit &&
              !ingredientUnits.some((unit) => unit === entry.unit) && (
                <option>{entry.unit}</option>
              )}
            {ingredientUnits.map((unit) => (
              <option key={unit}>{unit}</option>
            ))}
          </SelectField>
          <InputField
            name={`ingredient-category-${entry.rowId}`}
            label="Sección"
            error={fieldErrors[`ingredient-category-${entry.rowId}`]}
            list="recipe-category-suggestions"
            help="Indica dónde buscarlo al hacer la compra. Por ejemplo, Despensa para el arroz y Huevos y lácteos para los huevos. Es opcional."
            value={entry.category}
            onChange={(event) =>
              updateIngredient(entry.rowId, {
                category: event.currentTarget.value,
              })
            }
          />
        </div>
      ))}
      <datalist id="recipe-ingredient-suggestions">
        {[
          ...new Set([
            'Arroz',
            'Huevos',
            'Aceite',
            'Sal',
            'Cebolla',
            ...data.recipes.flatMap((recipe) =>
              Array.isArray(recipe.ingredients)
                ? (recipe.ingredients as Ingredient[]).map(({ name }) => name)
                : [],
            ),
          ]),
        ].map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <datalist id="recipe-category-suggestions">
        {[
          'Despensa',
          'Frutas y verduras',
          'Huevos y lácteos',
          'Carnes y pescados',
          'Congelados',
        ].map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <Button type="button" variant="secondary" onClick={addIngredient}>
        <Icon name="plus" />
        Añadir ingrediente
      </Button>
    </fieldset>
  );
}
