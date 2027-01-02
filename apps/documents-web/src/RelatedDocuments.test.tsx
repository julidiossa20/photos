// @vitest-environment jsdom
import { ApiError } from '@photos/api-client';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from './api';
import { RelatedDocuments } from './RelatedDocuments';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('muestra bajo la nota el motivo del rechazo y conserva lo escrito', async () => {
  vi.spyOn(api, 'documents').mockImplementation(async (_path, init) => {
    if (init?.method === 'POST')
      throw new ApiError(
        400,
        'INVALID_INPUT',
        'Revisa los datos enviados.',
        'req',
        [{ path: ['note'], message: 'Acorta la nota a 1000 caracteres.' }],
      );
    return [
      {
        id: 'renovacion',
        name: 'Renovación',
        mime: 'application/pdf',
        kind: 'related',
        note: '',
        editable: true,
      },
    ] as never;
  });
  render(
    <MemoryRouter>
      <RelatedDocuments id="contrato" canEdit />
    </MemoryRouter>,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Editar relación' }),
  );
  const note = screen.getByLabelText('Nota (opcional)') as HTMLTextAreaElement;
  fireEvent.change(note, { target: { value: 'Renovada en enero' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar relación' }));

  await waitFor(() => expect(note.getAttribute('aria-invalid')).toBe('true'));
  expect(
    document.getElementById(note.getAttribute('aria-describedby') ?? '')
      ?.textContent,
  ).toBe('Acorta la nota a 1000 caracteres.');
  expect(document.activeElement).toBe(note);
  expect(note.value).toBe('Renovada en enero');
  expect(screen.queryByText(/Revisa los datos/)).toBeNull();
});
