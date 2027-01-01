import { scaleIngredient } from '@photos/shared';
import { useState } from 'react';
import type { Item } from '../../../client';
import { text } from '../../../utils/homePresentation';
import './recipes.css';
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
  function scale(quantity: string | null, unit: string) {
    return quantity === null
      ? 'Al gusto'
      : `${scaleIngredient(quantity, base, servings)} ${unit}`.trim();
  }
  const steps = text(recipe.steps)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  return (
    <details className="home-recipe-view">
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
      {parts.length > 0 && (
        <>
          <h4>Ingredientes</h4>
          <ul className="home-list">
            {parts.map((part, index) => (
              <li key={`${part.name}-${index}`}>
                <strong>{scale(part.quantity, part.unit)}</strong> {part.name}
              </li>
            ))}
          </ul>
        </>
      )}
      {steps.length > 0 && (
        <>
          <h4>Preparación</h4>
          <ol className="home-recipe-method">
            {steps.map((step, index) => (
              <li key={`${index}-${step}`}>{step}</li>
            ))}
          </ol>
        </>
      )}
      {text(recipe.notes) && <p>{text(recipe.notes)}</p>}
    </details>
  );
}
