import { describe, expect, it } from 'vitest';
import {
  returnApplication,
  safeReturnPath,
  signInUrl,
} from '../src/auth-return.ts';

const origin = 'https://fotos.example.test';

describe('Destino de retorno tras iniciar sesión', () => {
  it('conserva rutas internas de las aplicaciones familiares', () => {
    expect(safeReturnPath('/library/albums?x=1#top')).toBe(
      '/library/albums?x=1#top',
    );
    expect(safeReturnPath('/documents/view/7')).toBe('/documents/view/7');
    expect(safeReturnPath('/home/')).toBe('/home/');
    expect(safeReturnPath('/auth/?view=control')).toBe('/auth/?view=control');
    expect(safeReturnPath(`${origin}/home/recipes`, origin)).toBe(
      '/home/recipes',
    );
  });

  it.each([
    '//evil.example/library',
    '/\\evil.example',
    '\\\\evil.example',
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'https://evil.example/library',
    `${origin}.evil.example/library`,
    'https://user:pass@fotos.example.test/library',
    'http://fotos.example.test/library',
    '/library\n/evil',
    '/\tlibrary',
    '/api/v1/auth/logout',
    '/library/../api/v1/users',
    '/documents/%2e%2e/api/v1/users',
    '/%2F%2Fevil.example',
    'library',
    '',
    `/library/${'a'.repeat(2050)}`,
  ])('rechaza %s', (value) => {
    expect(safeReturnPath(value, origin)).toBeUndefined();
  });

  it('rechaza valores que no son texto', () => {
    expect(safeReturnPath(undefined)).toBeUndefined();
    expect(safeReturnPath(['/library'])).toBeUndefined();
  });

  it('identifica la aplicación del destino', () => {
    expect(returnApplication('/library/places')).toBe('photos');
    expect(returnApplication('/documents/')).toBe('documents');
    expect(returnApplication('/home/')).toBe('home');
    expect(returnApplication('/auth/')).toBeUndefined();
    expect(returnApplication('/homework')).toBeUndefined();
  });

  it('construye la entrada central sin destinos inseguros', () => {
    expect(signInUrl('/documents/view/7')).toBe(
      '/auth/?return=%2Fdocuments%2Fview%2F7',
    );
    expect(signInUrl('//evil.example')).toBe('/auth/');
    expect(signInUrl('/library', 'register')).toBe(
      '/auth/?view=register&return=%2Flibrary',
    );
  });
});
