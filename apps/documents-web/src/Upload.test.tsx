// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from './api';
import { Upload } from './Upload';
import { collectDropped, importLabel } from './uploadFiles';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const file = (name: string, content = 'Contenido sintético') =>
  new File([content], name, { type: 'text/plain' });

it('sube archivos sueltos a la bandeja sin carpeta y reintenta solo los fallidos', async () => {
  let failSecond = true;
  const upload = vi
    .spyOn(api, 'documentUpload')
    .mockImplementation(async (_query, selected) => {
      if (selected.name === 'gas.txt' && failSecond) {
        failSecond = false;
        throw new Error('No pudimos conectar con el servidor.');
      }
      return { pending: false } as never;
    });
  const organize = vi.fn();
  render(
    <Upload
      folders={[]}
      selected=""
      context=""
      admin
      close={vi.fn()}
      changed={vi.fn()}
      organize={organize}
    />,
  );
  fireEvent.change(screen.getByLabelText('Seleccionar archivos'), {
    target: {
      files: [file('luz.txt'), file('gas.txt'), file('vacío.txt', '')],
    },
  });
  expect(screen.getByText(/El archivo está vacío/)).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Subir 2 archivos' }));
  await screen.findByRole('button', { name: 'Reintentar fallidos' });
  expect(screen.getByText(/No pudimos conectar/)).not.toBeNull();
  const [query] = upload.mock.calls[0] ?? [];
  expect(query?.has('folder')).toBe(false);
  expect(query?.get('mode')).toBe('inbox');
  expect(query?.has('sourcePath')).toBe(false);
  expect(query?.get('batchLabel')).not.toContain('/');
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar fallidos' }));
  await screen.findByText('Se subieron 2 de 3 archivos', { exact: false });
  expect(upload.mock.calls.map(([, selected]) => selected.name)).toEqual([
    'luz.txt',
    'gas.txt',
    'gas.txt',
  ]);
  fireEvent.click(
    screen.getByRole('button', { name: 'Abrir la bandeja de entrada' }),
  );
  expect(organize).toHaveBeenCalledWith(upload.mock.calls[0]?.[0].get('batch'));
});

it('lee carpetas soltadas con su ruta relativa', async () => {
  const entry = (name: string, children?: FileSystemEntry[]) =>
    (children
      ? {
          name,
          isFile: false,
          isDirectory: true,
          createReader: () => {
            let pending = [children];
            return {
              readEntries: (resolve: (items: FileSystemEntry[]) => void) => {
                resolve(pending[0] ?? []);
                pending = [];
              },
            };
          },
        }
      : {
          name,
          isFile: true,
          isDirectory: false,
          file: (resolve: (value: File) => void) => resolve(file(name)),
        }) as unknown as FileSystemEntry;
  const folder = entry('Facturas', [
    entry('luz.pdf'),
    entry('2026', [entry('agua.pdf')]),
  ]);
  const sources = await collectDropped({
    items: [{ kind: 'file', webkitGetAsEntry: () => folder }],
    files: [],
  } as unknown as DataTransfer);
  expect(sources.map(({ path }) => path)).toEqual([
    'Facturas/luz.pdf',
    'Facturas/2026/agua.pdf',
  ]);
  expect(importLabel(sources)).toBe('Facturas');
  expect(
    importLabel([{ file: file('a.txt'), path: 'a.txt' }], new Date(2027, 0, 1)),
  ).toBe('Importación del 1 de enero de 2027');
});

it('exige una carpeta si la cuenta no puede usar la bandeja general', async () => {
  render(
    <Upload
      folders={
        [
          { id: 'f', parentId: null, name: 'Familia', canOrganize: false },
        ] as never
      }
      selected=""
      context=""
      close={vi.fn()}
      changed={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText('Seleccionar archivos'), {
    target: { files: [file('luz.txt')] },
  });
  await waitFor(() =>
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Subir 1 archivo' })
        .disabled,
    ).toBe(true),
  );
  fireEvent.change(screen.getByLabelText('Carpeta de destino (opcional)'), {
    target: { value: 'f' },
  });
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Subir 1 archivo' })
      .disabled,
  ).toBe(false);
});
