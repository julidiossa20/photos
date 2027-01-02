import { ApiError } from '@photos/api-client';
import { expect, it } from 'vitest';
import { readRecordPayload, recordFieldErrors } from './recordPayload';

it('preserves ingredient precision and maps server errors to the submitted rows', async () => {
  const form = new FormData();
  form.set('name', 'Arroz');
  form.set('servings', '4');
  const rows: string[] = [];
  const change = await readRecordPayload(
    form,
    'recipes',
    [
      { rowId: 'empty', name: '', quantity: null, unit: '', category: '' },
      {
        rowId: 'rice',
        name: 'Arroz',
        quantity: '1/2',
        unit: 'kg',
        category: 'Despensa',
      },
    ],
    rows,
  );
  expect(change).toMatchObject({
    name: 'Arroz',
    servings: 4,
    ingredients: [{ name: 'Arroz', quantity: '0.5' }],
  });
  expect(rows).toEqual(['rice']);
  expect(
    recordFieldErrors(
      new ApiError(400, 'INVALID_HOME_INPUT', 'Revisa la receta.', undefined, [
        {
          path: ['ingredients', 0, 'quantity'],
          message: 'Revisa la cantidad.',
        },
      ]),
      rows,
    ),
  ).toEqual([['ingredient-quantity-rice', 'Revisa la cantidad.']]);
});

it('serializes movement amounts as exact minor units with their original currency', async () => {
  const form = new FormData();
  form.set('amount', '1234,56');
  form.set('currency', 'EUR');
  form.set('country', 'ES');
  expect(await readRecordPayload(form, 'movements', [], [])).toMatchObject({
    amount: '123456',
    currency: 'EUR',
    country: 'ES',
  });
});
