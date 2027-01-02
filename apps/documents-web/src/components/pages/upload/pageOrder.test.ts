import { describe, expect, it } from 'vitest';
import { movePage, removePage, scanFileName } from './pageOrder';

describe('captured pages', () => {
  it('moves a page up or down and keeps the edges unchanged', () => {
    expect(movePage(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(movePage(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
    expect(movePage(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(movePage(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });

  it('removes one page', () => {
    expect(removePage(['a', 'b', 'c'], 1)).toEqual(['a', 'c']);
  });

  it('names the PDF safely and falls back to the date', () => {
    expect(scanFileName(' Factura: luz/agua.pdf ')).toBe(
      'Factura luz agua.pdf',
    );
    expect(scanFileName('', new Date(2027, 0, 5, 8, 7))).toBe(
      'Documento escaneado 2027-01-05 08.07.pdf',
    );
  });
});
