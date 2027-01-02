// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { MediaImage } from './MediaImage';

afterEach(cleanup);

const id = '00000000-0000-4000-8000-000000000001';

it('muestra el original autorizado cuando faltan la vista previa y la miniatura', () => {
  render(<MediaImage id={id} kind="preview" alt="Cumpleaños" original />);
  fireEvent.error(screen.getByRole('img', { name: 'Cumpleaños' }));
  expect(
    screen.getByRole('img', { name: 'Cumpleaños' }).getAttribute('src'),
  ).toContain('/derivatives/thumbnail');
  fireEvent.error(screen.getByRole('img', { name: 'Cumpleaños' }));
  expect(
    screen.getByRole('img', { name: 'Cumpleaños' }).getAttribute('src'),
  ).toContain(`/media/${id}/original`);
  fireEvent.error(screen.getByRole('img', { name: 'Cumpleaños' }));
  expect(screen.getByText('Preparando vista previa…')).toBeTruthy();
});

it('sin permiso no pide el original', () => {
  render(<MediaImage id={id} kind="preview" alt="Cumpleaños" />);
  fireEvent.error(screen.getByRole('img', { name: 'Cumpleaños' }));
  fireEvent.error(screen.getByRole('img', { name: 'Cumpleaños' }));
  expect(screen.getByText('Preparando vista previa…')).toBeTruthy();
});
