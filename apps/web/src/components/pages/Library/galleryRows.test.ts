import { describe, expect, it } from 'vitest';
import { galleryRows } from './galleryRows';

describe('filas de miniaturas', () => {
  it('ajusta las filas completas y conserva el orden sin agrandar la última', () => {
    const items = Array.from({ length: 7 }, (_, id) => ({
      id,
      width: 900,
      height: 600,
    }));
    const rows = galleryRows(items, 950, 200);
    expect(
      rows.flatMap(({ items }) => items.map(({ item }) => item.id)),
    ).toEqual(items.map(({ id }) => id));
    const first = rows[0];
    if (!first) throw new Error('Falta la primera fila');
    expect(
      first.items.reduce((sum, item) => sum + item.width, 0) +
        4 * (first.items.length - 1),
    ).toBeCloseTo(950);
    expect(rows.at(-1)?.height).toBeLessThanOrEqual(200);
  });

  it('usa una proporción segura si faltan dimensiones', () => {
    expect(
      galleryRows([{ width: null, height: null }], 950, 200)[0],
    ).toMatchObject({ height: 200, items: [{ width: 200 }] });
  });
});
