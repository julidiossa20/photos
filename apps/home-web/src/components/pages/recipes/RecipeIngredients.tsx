import { scaleIngredient } from '@photos/shared';
import { useState } from 'react';
import type { Item } from '../../../client';
import { text } from '../../../utils/homePresentation';
export function Ingredients({ recipe }: { recipe: Item }) {
  const base = Number(recipe.servings ?? 1);
  const [servings, setServings] = useState(base);
  const parts = Array.isArray(recipe.ingredients)
    ? (recipe.ingredients as {
        name: string;
        quantity: string | null;
        unit: string;
      }[])
    : [];
  function scale(quantity: string | null) {
    return quantity === null
      ? 'Al gusto'
      : scaleIngredient(quantity, base, servings);
  }
  return (
    <details>
      <summary>Ingredientes y preparación</summary>
      <label>
        Raciones{' '}
        <input
          type="number"
          min={1}
          max={1000}
          value={servings}
          onChange={(event) =>
            setServings(
              Math.max(
                1,
                Math.min(
                  1000,
                  Math.trunc(event.currentTarget.valueAsNumber) || 1,
                ),
              ),
            )
          }
        />
      </label>
      <ul className="home-list">
        {parts.map((part, index) => (
          <li key={`${part.name}-${index}`}>
            {part.name} {scale(part.quantity)} {part.unit}
          </li>
        ))}
      </ul>
      <p>{text(recipe.steps)}</p>
      <p>{text(recipe.notes)}</p>
    </details>
  );
}
