// @vitest-environment jsdom
import { ApiError } from '@photos/api-client';
import { signInUrl } from '@photos/shared';
import type { MediaItem, MediaPage, ReviewResult } from '@photos/shared';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthForm } from '../components/pages/Auth/AuthForm';
import { LoginPage } from '../components/pages/Auth/LoginPage';
import { api } from '../services/api';
import type { Session } from '../store/session-context';
import { SessionContext } from '../store/session-context';
import { AppRoutes } from './AppRoutes';
import { browserNavigation } from './CentralSignIn';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});
beforeEach(() => {
  vi.spyOn(api, 'familyStatus').mockResolvedValue({
    role: 'administrator',
    admin: true,
    epoch: '0',
  });
  vi.spyOn(api, 'mediaTimeline').mockResolvedValue({ months: [], undated: 0 });
});
function show(path: string, session: Session) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SessionContext.Provider
        value={{ session, reload: vi.fn(), clear: vi.fn() }}
      >
        <AppRoutes />
      </SessionContext.Provider>
    </MemoryRouter>,
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

/** The Android build keeps its own form; the web build uses /auth/. */
function showAndroidForm(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SessionContext.Provider
        value={{
          session: { state: 'anonymous' },
          reload: vi.fn(),
          clear: vi.fn(),
        }}
      >
        <Routes>
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<AuthForm registering />} />
        </Routes>
      </SessionContext.Provider>
    </MemoryRouter>,
  );
}

describe('Rutas iniciales', () => {
  it('reserva el centro de ayuda y los artículos para una sesión activa', async () => {
    const leave = vi
      .spyOn(browserNavigation, 'replace')
      .mockImplementation(() => undefined);
    show('/help/organize#revisión-rápida', { state: 'anonymous' });
    await waitFor(() =>
      expect(leave).toHaveBeenCalledWith(
        signInUrl('/help/organize#revisión-rápida'),
      ),
    );
    expect(String(leave.mock.calls[0]?.[0])).toMatch(
      /^\/auth\/\?return=%2Fhelp%2Forganize%23/,
    );
    expect(
      screen.queryByRole('heading', { name: 'Organizar tu biblioteca' }),
    ).toBeNull();
    expect(screen.queryByRole('link', { name: 'Ayuda' })).toBeNull();
  });

  it('abre la biblioteca desde la raíz con sesión y sin página intermedia', async () => {
    const leave = vi.spyOn(browserNavigation, 'replace');
    vi.spyOn(api, 'familyStatus').mockReturnValue(new Promise(() => {}));
    show('/', {
      state: 'authenticated',
      user: {
        id: 'root-test',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    expect(
      await screen.findByText('Consultando el acceso familiar…'),
    ).toBeTruthy();
    expect(screen.queryByText(/Tu espacio/)).toBeNull();
    expect(leave).not.toHaveBeenCalled();
  });

  it('envía la raíz sin sesión al inicio de sesión central de Photos', async () => {
    const leave = vi
      .spyOn(browserNavigation, 'replace')
      .mockImplementation(() => undefined);
    show('/', { state: 'anonymous' });
    await waitFor(() =>
      expect(leave).toHaveBeenCalledWith('/auth/?return=%2Flibrary'),
    );
    expect(screen.queryByRole('button', { name: 'Crear cuenta' })).toBeNull();
  });

  it('busca artículos locales sin tildes y abre sus secciones y enlaces relacionados', async () => {
    show('/help', {
      state: 'authenticated',
      user: {
        id: 'help-test',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    expect(
      await screen.findByText(
        '¿En qué podemos ayudarte?',
        { selector: 'h1' },
        { timeout: 5000 },
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole('link', {
        name: '¿Por qué no puedo crear una cuenta o iniciar sesión?',
      }),
    ).toBeTruthy();
    const search = screen.getByRole('searchbox', {
      name: 'Buscar en la ayuda',
    });
    fireEvent.change(search, { target: { value: 'contrasena sesiones' } });
    const result = await screen.findByRole('link', {
      name: /Primeros pasos y cuenta/,
    });
    expect(result.getAttribute('href')).toBe(
      '/help/account#perfil-contrase%C3%B1a-y-sesiones',
    );
    fireEvent.click(result);
    expect(
      await screen.findByText('Primeros pasos y cuenta', { selector: 'h1' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: 'Perfil, contraseña y sesiones',
      }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: 'Guía técnica del administrador' })
        .getAttribute('href'),
    ).toMatch(/^https:\/\/github\.com\//);
  }, 15_000);

  it('abre la ayuda contextual de Organizar y permite consultar sus atajos', async () => {
    vi.spyOn(api, 'listPhotoGroups').mockResolvedValue({
      items: [],
      nextCursor: null,
    });
    vi.spyOn(api, 'suggestions').mockResolvedValue({
      counts: {},
      groups: [],
      photos: 0,
      measured: 0,
      delayed: 0,
    });
    vi.spyOn(api, 'reviewSummary').mockResolvedValue({
      states: { pending: 0, reviewed: 0, deferred: 0 },
      needs: { album: 0, tags: 0, capture: 0, location: 0 },
    });
    const session: Session = {
      state: 'authenticated',
      user: {
        id: 'help-test',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    };
    const library = show('/library/organize', session);
    await screen.findByText('Tu biblioteca está vacía.');
    await screen.findByText('Aún no has guardado grupos.');
    const destination = (
      await screen.findByRole(
        'link',
        { name: 'Ayuda sobre Organizar' },
        { timeout: 5000 },
      )
    ).getAttribute('href');
    expect(destination).toBe('/auth/help/organize');
    library.unmount();
    show('/help/organize', session);
    expect(
      await screen.findByRole('heading', { name: 'Organizar tu biblioteca' }),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('link', {
        name: 'Consulta los atajos del visor y de la revisión rápida',
      }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Atajos de teclado' }),
    ).toBeTruthy();
    expect(screen.getByRole('table')).toBeTruthy();
  });

  const helpSession: Session = {
    state: 'authenticated',
    user: {
      id: 'help-learning',
      name: 'Ada',
      email: 'ada@example.test',
      role: 'USER',
      createdAt: '2025-01-01T00:00:00Z',
    },
  };

  it('encuentra las tareas usando expresiones cotidianas', async () => {
    show('/help', helpSession);
    const search = await screen.findByRole('searchbox', {
      name: 'Buscar en la ayuda',
    });
    expect(
      screen.getByRole('link', { name: 'Crear un álbum' }).getAttribute('href'),
    ).toBe('/help/albums#crear-un-%C3%A1lbum');
    for (const [query, section] of [
      ['borrar una foto', /Borrar una foto y enviarla a Papelera/],
      ['recuperar recuerdos', /Recuperar una foto/],
      ['cambiar una fecha', /Cambiar la fecha de una foto/],
    ] as const) {
      fireEvent.change(search, { target: { value: query } });
      expect(await screen.findByRole('link', { name: section })).toBeTruthy();
    }
  });

  it('abre un detalle enlazado y ofrece continuar en la aplicación', async () => {
    show('/help/metadata#detalles-de-los-datos-originales', helpSession);
    const summary = await screen.findByText(
      'Detalles de los datos originales',
      { selector: 'summary' },
    );
    await waitFor(() => expect(summary.closest('details')?.open).toBe(true));
    expect(
      screen.getByRole('link', { name: 'Ir a Etiquetas' }).getAttribute('href'),
    ).toBe('/library/tags');
  });

  it.each([
    [{ pending: 3, reviewed: 2, deferred: 5 }, 10, '20%', 'Retoma la revisión'],
    [
      { pending: 0, reviewed: 0, deferred: 0 },
      1,
      '0%',
      'Tu biblioteca está vacía',
    ],
    [
      { pending: 0, reviewed: 8, deferred: 0 },
      8,
      '100%',
      'Todos los archivos activos están revisados',
    ],
    [
      { pending: 0, reviewed: 1, deferred: 2 },
      3,
      '33,3%',
      'Puedes recuperar los archivos omitidos',
    ],
    [
      { pending: 1, reviewed: 1999, deferred: 0 },
      2000,
      '99,9%',
      'Retoma la revisión',
    ],
  ] as const)(
    'muestra el progreso de revisión con %j',
    async (states, max, percent, description) => {
      vi.spyOn(api, 'reviewSummary').mockResolvedValue({
        states,
        needs: { album: 0, tags: 0, capture: 0, location: 0 },
      });
      show('/library/organize', {
        state: 'authenticated',
        user: {
          id: 'test',
          name: 'Ada',
          email: 'ada@example.test',
          role: 'USER',
          createdAt: '2025-01-01T00:00:00Z',
        },
      });
      const progress = await screen.findByRole('progressbar', {
        name: /revisados/,
      });
      expect(progress.getAttribute('max')).toBe(String(max));
      expect(progress.getAttribute('value')).toBe(String(states.reviewed));
      expect(progress.getAttribute('aria-valuetext')?.replace(/\s/g, '')).toBe(
        percent,
      );
      expect(
        screen.getByText(new RegExp(`^${percent.replace('%', '\\s*%')}$`)),
      ).toBeTruthy();
      expect(screen.getByText(description, { exact: false })).toBeTruthy();
      expect(
        screen.getByRole('link', { name: `Omitidos (${states.deferred})` }),
      ).toBeTruthy();
    },
  );

  it('mantiene la selección masiva al incorporar y modificar archivos durante la paginación y los lotes', async () => {
    const photo = (id: string, revision = 0): MediaItem => ({
      id,
      title: id,
      kind: 'photo',
      revision: 0,
      mime: 'image/png',
      originalName: `${id}.png`,
      size: 1,
      description: null,
      width: null,
      height: null,
      durationSeconds: null,
      localTime: null,
      capturedAt: null,
      camera: null,
      captureSource: null,
      hasLocation: false,
      archived: false,
      favorite: false,
      trashedAt: null,
      modifiedAt: null,
      processingStatus: 'pending',
      conflicts: [],
      review: { state: 'pending', revision, reviewedAt: null },
    });
    const first = Array.from({ length: 100 }, (_, index) =>
      photo(`foto-${index}`),
    );
    const moved = photo('foto-0', 1);
    const oldLast = photo('último');
    let catalogue = [photo('foto-0'), oldLast];
    const cursor = { id: 'foto-99', sortAt: '2026-12-01T00:00:00Z' };
    const secondPage = deferred<MediaPage>();
    const firstBatch = deferred<ReviewResult>();
    const list = vi
      .spyOn(api, 'listMedia')
      .mockImplementation(
        async (
          after,
          _signal,
          _view,
          _album,
          _search,
          _exclude,
          _period,
          options,
        ) => {
          if (options?.only) return { items: [moved], nextCursor: null };
          if (after) return secondPage.promise;
          if (options?.limit === 100)
            return { items: first, nextCursor: cursor };
          return { items: catalogue, nextCursor: null };
        },
      );
    const update = vi
      .spyOn(api, 'updateReview')
      .mockReturnValueOnce(firstBatch.promise)
      .mockImplementation(async ({ targets }) => ({
        items: targets.map(({ id }) => ({ id, status: 'applied' })),
      }));
    show('/library?need=album', {
      state: 'authenticated',
      user: {
        id: 'test',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Seleccionar' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Seleccionar todos los resultados' }),
    );
    await waitFor(() =>
      expect(list.mock.calls.some(([after]) => after?.id === cursor.id)).toBe(
        true,
      ),
    );
    expect(
      (
        screen.getByRole('button', {
          name: 'Seleccionar todos los resultados',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    // Another session moves a file across the cursor and imports an eligible file.
    const importedWhileReading = photo('importado-durante-lectura');
    await act(async () =>
      secondPage.resolve({
        items: [moved, oldLast, importedWhileReading],
        nextCursor: null,
      }),
    );
    await screen.findByText('102 seleccionados');
    expect(update).not.toHaveBeenCalled();
    catalogue = [moved, photo('importado-después-del-recuento')];
    fireEvent.click(
      screen.getByRole('button', { name: 'Marcar como revisados' }),
    );
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    catalogue = [...catalogue, photo('importado-después-de-confirmar')];
    await act(async () =>
      firstBatch.resolve({
        items: first.map(({ id }) => ({
          id,
          status: id === moved.id ? 'conflict' : 'applied',
        })),
      }),
    );
    await screen.findByText(
      '101 de 102 archivos procesados. 1 queda en la selección.',
    );
    expect(update.mock.calls.map(([body]) => body.targets)).toEqual([
      first.map(({ id }) => ({ id, revision: 0 })),
      [oldLast, importedWhileReading].map(({ id }) => ({ id, revision: 0 })),
    ]);
  });

  it.each(['Archivar', 'Mover a la papelera'])(
    'conserva Siguiente tras %s y mantiene el panel al avanzar',
    async (action) => {
      const item = {
        id: 'media-a',
        title: 'Archivo de prueba',
        kind: 'photo',
        processingStatus: 'pending',
        review: { state: 'pending', revision: 0, reviewedAt: null },
      } as MediaItem;
      vi.spyOn(api, 'getMedia').mockImplementation(async (id) => ({
        ...item,
        id,
        title: id === item.id ? item.title : 'Siguiente archivo',
      }));
      vi.spyOn(api, 'saveReviewPosition').mockResolvedValue(undefined);
      vi.spyOn(api, 'nextReview').mockResolvedValue({ id: 'media-b' });
      vi.spyOn(api, 'editMedia').mockResolvedValue({
        ...item,
        archived: action === 'Archivar',
        trashedAt: action === 'Archivar' ? null : '2026-12-01',
      });
      show('/library/media-a?queue=1', {
        state: 'authenticated',
        user: {
          id: 'test',
          name: 'Ada',
          email: 'ada@example.test',
          role: 'USER',
          createdAt: '2025-01-01T00:00:00Z',
        },
      });
      fireEvent.click(
        await screen.findByRole('button', { name: 'Más acciones' }),
      );
      fireEvent.click(screen.getByRole('button', { name: action }));
      await screen.findByRole('button', {
        name: action === 'Archivar' ? 'Desarchivar' : 'Restaurar',
      });
      fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
      expect(
        await screen.findByRole('heading', { name: 'Siguiente archivo' }),
      ).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Archivar' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Restaurar' })).toBeNull();
      fireEvent.keyDown(window, { key: 'ArrowLeft' });
      expect(
        await screen.findByRole('heading', { name: 'Archivo de prueba' }),
      ).toBeTruthy();
    },
  );

  it('abre una categoría de Organizar en la galería con el filtro correspondiente', async () => {
    vi.spyOn(api, 'reviewSummary').mockResolvedValue({
      states: { pending: 3, reviewed: 2, deferred: 1 },
      needs: { album: 4, tags: 2, capture: 1, location: 0 },
    });
    const list = vi
      .spyOn(api, 'listMedia')
      .mockResolvedValue({ items: [], nextCursor: null });
    show('/library/organize', {
      state: 'authenticated',
      user: {
        id: 'test',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    fireEvent.click(await screen.findByRole('link', { name: 'Sin álbum (4)' }));
    expect(
      await screen.findByRole('heading', { name: 'Sin álbum' }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(list.mock.calls[0]?.[4]).toEqual({ need: 'album' }),
    );
    expect(
      await screen.findByText('No hay archivos con estos filtros'),
    ).toBeTruthy();
  });

  it('avanza por el cursor del filtro y deshace por ID sin volver a la cola general', async () => {
    const first = {
      id: 'media-a',
      title: 'Agosto A',
      kind: 'photo',
      processingStatus: 'pending',
      review: { state: 'pending', revision: 3, reviewedAt: null },
    } as MediaItem;
    const second = { ...first, id: 'media-b', title: 'Agosto B' };
    const cursor = { id: first.id, sortAt: '2015-08-03T00:00:00Z' };
    const list = vi
      .spyOn(api, 'listMedia')
      .mockImplementation(async (after) =>
        after
          ? { items: [second], nextCursor: null }
          : { items: [first], nextCursor: cursor },
      );
    vi.spyOn(api, 'getMedia').mockImplementation(async (id) =>
      id === first.id ? first : second,
    );
    const general = vi.spyOn(api, 'nextReview');
    const change = vi.spyOn(api, 'updateReview').mockResolvedValue({
      items: [{ id: first.id, status: 'applied' }],
    });
    show('/library?need=album&kind=photo&from=2015-08-01&to=2015-08-31', {
      state: 'authenticated',
      user: {
        id: 'test',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Revisar estos resultados' }),
    );
    await screen.findByRole('heading', { name: first.title || '' });
    fireEvent.keyDown(window, { key: 'r', repeat: true });
    expect(change).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'r' });
    await screen.findByRole('heading', { name: second.title || '' });
    expect(list.mock.calls.at(-1)?.[0]).toEqual(cursor);
    expect(list.mock.calls.at(-1)?.[4]).toEqual({
      need: 'album',
      kind: 'photo',
      from: '2015-08-01',
      to: '2015-08-31',
    });
    expect(general).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Deshacer revisión de Agosto A' }),
    );
    await screen.findByText('Revisión restaurada en Agosto A.');
    expect(change).toHaveBeenLastCalledWith({
      state: 'pending',
      undo: true,
      targets: [{ id: first.id, revision: 4 }],
    });
  });

  it('salta sin páginas intermedias y cancela el periodo anterior al volver a cambiar', async () => {
    vi.spyOn(api, 'mediaTimeline').mockResolvedValue({
      months: [
        { period: '2026-12', count: 5, coverId: null },
        { period: '2008-03', count: 1, coverId: null },
      ],
      undated: 1,
    });
    const listMedia = vi
      .spyOn(api, 'listMedia')
      .mockImplementation(
        async (_cursor, _signal, _view, _album, _search, _exclude, period) => {
          if (period === '2008-03') return new Promise(() => {});
          return { items: [], nextCursor: null };
        },
      );
    show('/library', {
      state: 'authenticated',
      user: {
        id: 'test',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Años' }));
    fireEvent.click(
      await screen.findByRole('button', { name: '2008, 1 elemento' }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'marzo, 1 elemento' }),
    );
    await waitFor(() =>
      expect(listMedia.mock.calls.some((call) => call[6] === '2008-03')).toBe(
        true,
      ),
    );
    const oldRequest = listMedia.mock.calls.find(
      (call) => call[6] === '2008-03',
    )?.[1];
    expect(oldRequest?.aborted).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Sin fecha' }));
    await waitFor(() => expect(oldRequest?.aborted).toBe(true));
    expect(listMedia.mock.calls.map((call) => call[6])).toEqual([
      'all',
      '2008-03',
      'unknown',
    ]);
    fireEvent.change(screen.getByLabelText('Densidad'), {
      target: { value: 'compact' },
    });
    expect(localStorage.getItem('photos-gallery-density')).toBe('compact');
  });
  it('envía desde administración la carpeta seleccionada con sus rutas de Takeout', async () => {
    vi.spyOn(api, 'takeoutInbox').mockResolvedValue({
      available: false,
      storageReady: true,
      sources: [],
      active: null,
    });
    vi.spyOn(api, 'mediaManagement').mockResolvedValue({
      originals: 0,
      bytes: 0,
      jobs: [],
    });
    const upload = vi.spyOn(api, 'uploadTakeoutFolder').mockResolvedValue({
      id: 'group-1',
      preview: {
        photos: 1,
        videos: 0,
        media: 1,
        unmatchedMedia: 1,
        ambiguous: 0,
      },
    });
    show('/library/manage', {
      state: 'authenticated',
      user: {
        id: 'test',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    const selected = await screen.findByRole('radio', {
      name: /Google Fotos — Carpeta exportada/,
    });
    expect(document.querySelectorAll('input[type="file"]')).toHaveLength(0);
    fireEvent.click(selected);
    expect(document.querySelectorAll('input[type="file"]')).toHaveLength(1);
    const directory = await screen.findByLabelText(
      'Seleccionar carpeta de Takeout',
    );
    expect(directory.hasAttribute('webkitdirectory')).toBe(true);
    expect(screen.queryByText(/Archivos ZIP/i)).toBeNull();
    const file = new File(['datos sintéticos'], 'foto.png', {
      type: 'image/png',
    });
    Object.defineProperty(file, 'webkitRelativePath', {
      value: 'Descarga/Takeout/Google\u00a0Fotos/Viaje/foto.png',
    });
    fireEvent.change(directory, { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Preparar carpeta' }));
    expect(upload).toHaveBeenCalledOnce();
    expect(
      upload.mock.calls[0]?.[0].get(
        `file:${encodeURIComponent('Takeout/Google\u00a0Fotos/Viaje/foto.png')}`,
      ),
    ).toEqual(file);
    await screen.findByRole('heading', {
      name: 'Importar fotografías y vídeos',
    });
  });
  it('reanuda la última importación interrumpida y solicita su cancelación', async () => {
    vi.spyOn(api, 'mediaManagement').mockResolvedValue({
      originals: 0,
      bytes: 0,
      jobs: [],
    });
    const inbox = {
      available: false,
      storageReady: true,
      sources: [],
      active: null,
    };
    const job = {
      id: 'group-1',
      kind: 'folder',
      completed: 1,
      total: 3,
      failed: 1,
    } as const;
    vi.spyOn(api, 'takeoutInbox')
      .mockResolvedValue({ ...inbox, jobs: [{ ...job, status: 'running' }] })
      .mockResolvedValueOnce({
        ...inbox,
        jobs: [{ ...job, status: 'interrupted' }],
      });
    const retry = vi
      .spyOn(api, 'retryTakeout')
      .mockResolvedValue({ id: job.id });
    const cancel = vi.spyOn(api, 'cancelTakeout').mockResolvedValue();
    show('/library/manage', {
      state: 'authenticated',
      user: {
        id: 'test',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    expect(await screen.findByText(/Importación interrumpida/)).toBeTruthy();
    fireEvent.change(
      screen.getByRole('combobox', { name: 'Historial de importaciones' }),
      {
        target: { value: job.id },
      },
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Reintentar importación' }),
    );
    expect(retry).toHaveBeenCalledWith(job.id);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Cancelar importación' }),
    );
    expect(cancel).toHaveBeenCalledWith(job.id);
    expect(await screen.findByText(/Cancelación solicitada/)).toBeTruthy();
    expect(
      (
        screen.getByRole('button', {
          name: 'Cancelar importación',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
  it('intenta iniciar sesión al registrar y explica un acceso rechazado', async () => {
    const register = vi.spyOn(api, 'register').mockResolvedValue();
    const login = vi
      .spyOn(api, 'login')
      .mockRejectedValue(
        new ApiError(401, 'UNAUTHORIZED', 'Credenciales inválidas.'),
      );
    showAndroidForm('/register');
    const name = await screen.findByLabelText('Nombre');
    fireEvent.change(name, { target: { value: 'Ada' } });
    fireEvent.change(screen.getByLabelText('Correo electrónico'), {
      target: { value: 'ada@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Contraseña'), {
      target: { value: 'passphrase-test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'contraseña anterior',
    );
    expect(register).toHaveBeenCalledOnce();
    expect(login).toHaveBeenCalledWith({
      email: 'ada@example.test',
      password: 'passphrase-test',
    });
  });
  it('envía a inicio de sesión desde una ruta privada sin sesión', async () => {
    const leave = vi
      .spyOn(browserNavigation, 'replace')
      .mockImplementation(() => undefined);
    show('/library/albums?x=1', { state: 'anonymous' });
    await waitFor(() =>
      expect(leave).toHaveBeenCalledWith(
        '/auth/?return=%2Flibrary%2Falbums%3Fx%3D1',
      ),
    );
    expect(screen.getByRole('status').textContent).toContain(
      'inicio de sesión',
    );
  });

  it('conserva en Android el formulario propio con el destino de retorno', async () => {
    showAndroidForm('/login');
    expect(
      await screen.findByRole('heading', { name: 'Inicia sesión' }),
    ).toBeTruthy();
    const email = screen.getByLabelText('Correo electrónico');
    expect(email.getAttribute('autocapitalize')).toBe('none');
    const password = screen.getByLabelText('Contraseña');
    expect(password.getAttribute('autocomplete')).toBe('current-password');
    expect(password.hasAttribute('aria-describedby')).toBe(false);
    const toggle = screen.getByRole('button', { name: 'Mostrar contraseña' });
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(password.getAttribute('type')).toBe('text');
  });

  it('confirma una solicitud de cuenta pendiente sin mostrarla como error', async () => {
    vi.spyOn(api, 'register').mockResolvedValue();
    vi.spyOn(api, 'login').mockRejectedValue(
      new ApiError(403, 'ACCOUNT_INACTIVE', 'Aprobación pendiente.'),
    );
    showAndroidForm('/register');
    fireEvent.change(await screen.findByLabelText('Nombre'), {
      target: { value: 'Ada' },
    });
    fireEvent.change(screen.getByLabelText('Correo electrónico'), {
      target: { value: 'ada@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Contraseña'), {
      target: { value: 'passphrase-test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(await screen.findByText(/Solicitud recibida/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('exhibe el estado de carga de una ruta privada', () => {
    show('/dashboard', { state: 'loading' });
    expect(screen.getByRole('status').textContent).toContain('Comprobando');
  });

  it('muestra el formulario de registro al navegar desde inicio de sesión', async () => {
    showAndroidForm('/login');
    fireEvent.click(screen.getByRole('link', { name: 'Crea una cuenta' }));

    expect(
      await screen.findByRole('heading', { name: 'Crea tu cuenta' }),
    ).toBeTruthy();
    const name = screen.getByLabelText('Nombre');
    const email = screen.getByLabelText('Correo electrónico');
    const password = screen.getByLabelText('Contraseña');
    const hint = screen.getByText(/Usa al menos 4 caracteres/);
    expect(password.getAttribute('aria-describedby')).toBe(hint.id);
    expect(password.getAttribute('autocomplete')).toBe('new-password');
    expect(password.getAttribute('minlength')).toBe('4');

    fireEvent.change(name, { target: { value: 'Ada' } });
    fireEvent.change(email, { target: { value: 'ada@example.test' } });
    fireEvent.change(password, { target: { value: 'passphrase-test' } });
    const form = name.closest('form');
    if (!form) throw new Error('Falta el formulario de registro');
    expect(Object.fromEntries(new FormData(form))).toEqual({
      name: 'Ada',
      email: 'ada@example.test',
      password: 'passphrase-test',
    });
    expect(screen.getByRole('button', { name: 'Crear cuenta' })).toBeTruthy();
  });

  it('presenta el perfil de la cuenta autenticada', async () => {
    vi.spyOn(api, 'listSessions').mockResolvedValue([]);
    show('/profile', {
      state: 'authenticated',
      user: {
        id: 'test',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    expect(await screen.findByRole('heading', { name: 'Perfil' })).toBeTruthy();
    expect(screen.getByText('ada@example.test')).toBeTruthy();
    expect(screen.getByText('Miembro de la familia')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Cambiar contraseña' }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('heading', { name: 'Cuentas familiares' }),
    ).toBeNull();
  });

  it('pide cambiar la contraseña temporal antes de cargar la biblioteca', async () => {
    show('/library', {
      state: 'authenticated',
      user: {
        id: 'temporary',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
        passwordTemporary: true,
        administratorPasswordRequired: true,
      },
    });

    const heading = screen.getByRole('heading', {
      name: 'Cambia tu contraseña temporal',
    });
    expect(heading.closest('main')?.contains(screen.getByText('Photos'))).toBe(
      true,
    );
    expect(
      screen.getByLabelText('Nueva contraseña').getAttribute('minlength'),
    ).toBe('12');
    expect(api.familyStatus).not.toHaveBeenCalled();
  });

  it('permite cambiar con el teclado entre aportaciones y solicitudes', async () => {
    vi.spyOn(api, 'myFamilyContributions').mockResolvedValue({
      items: [],
      next: null,
    });
    vi.spyOn(api, 'myRemovals').mockResolvedValue([]);
    show('/library/family', {
      state: 'authenticated',
      user: {
        id: 'family-activity',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    await screen.findByText('No hay aportaciones con este estado.');
    const contributions = screen.getByRole('tab', { name: 'Mis aportaciones' });
    contributions.focus();
    fireEvent.keyDown(contributions, { key: 'ArrowRight' });

    const requests = screen.getByRole('tab', {
      name: 'Mis solicitudes de eliminación',
      selected: true,
    });
    expect(document.activeElement).toBe(requests);
    expect(
      screen.getByRole('tabpanel', { name: 'Mis solicitudes de eliminación' })
        .textContent,
    ).toContain('No hay solicitudes con este estado.');
  });

  it('distingue sesiones y conserva la recuperación de cuentas exclusivamente para administración', async () => {
    const expiresAt = '2027-01-26T00:00:00Z';
    vi.spyOn(api, 'listSessions').mockResolvedValue([
      { id: 'local', current: true, expiresAt, channel: 'web' },
      { id: 'remote', current: false, expiresAt, channel: 'android' },
    ]);
    vi.spyOn(api, 'familyStatus').mockResolvedValue({
      role: 'administrator',
      admin: true,
      epoch: '0',
    });
    vi.spyOn(api, 'familyAccounts').mockResolvedValue({
      registrationEnabled: false,

      counts: { contributions: 0, removals: 0, unorganized: 0 },
      accounts: [
        {
          id: 'family',
          name: 'Mariana',
          email: 'mariana@example.test',
          role: 'reader',
          installationRole: 'USER',
          protected: false,
          accepted: true,
          state: 'active',
          lastAccess: null,
        },
      ],
      history: [
        {
          id: 'history-upload',
          action: 'represented_write POST /api/v1/media/upload',
          createdAt: expiresAt,
          actor: 'Ada Administradora',
          target: 'Mariana',
        },
        {
          id: 'history-organize',
          action: 'represented_write POST /api/v1/family/albums/audit-id/items',
          createdAt: expiresAt,
          actor: 'Ada Administradora',
          target: 'Mariana',
        },
      ],
    });
    vi.spyOn(api, 'familyTree').mockResolvedValue({
      folders: [],
      albums: [],
    });
    vi.spyOn(api, 'familyContributions').mockResolvedValue({
      items: [],
      next: null,
    });
    const revoke = vi.spyOn(api, 'revokeSession').mockResolvedValue(undefined);
    const pending = deferred<void>();
    const reset = vi
      .spyOn(api, 'updateFamilyAccount')
      .mockReturnValue(pending.promise);
    show('/profile', {
      state: 'authenticated',
      user: {
        id: 'admin',
        name: 'Ada Administradora',
        email: 'admin@example.test',
        role: 'ADMIN',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    expect(await screen.findByRole('heading', { name: 'Perfil' })).toBeTruthy();
    expect(
      screen.queryByLabelText('Contraseña actual', { exact: true }),
    ).toBeNull();
    expect(await screen.findByText('Esta sesión')).toBeTruthy();
    expect(screen.getByText('Aplicación Android')).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Cerrar sesión remota' }),
    );
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('remote'));
    const control = screen.getAllByRole('link', {
      name: 'Centro de control',
    })[0];
    if (!control) throw new Error('Falta el Centro de control');
    expect(control.getAttribute('href')).toBe('/auth/?view=control');
    cleanup();
    show('/library/control', {
      state: 'authenticated',
      user: {
        id: 'admin',
        name: 'Ada Administradora',
        email: 'admin@example.test',
        role: 'ADMIN',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    await screen.findByRole('heading', { name: 'Centro de control' });
    fireEvent.change(await screen.findByLabelText('Usuario', { exact: true }), {
      target: { value: 'family' },
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Seguridad' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Restablecer contraseña' }),
    );
    const current = screen.getByLabelText('Tu contraseña de administrador');
    const password = screen.getByLabelText('Contraseña temporal de la cuenta');
    const confirmation = screen.getByLabelText('Confirmar contraseña temporal');
    const form = current.closest('form');
    if (!form) throw new Error('Falta el formulario de recuperación');
    fireEvent.change(current, { target: { value: 'actual-test-only' } });
    fireEvent.change(password, { target: { value: 'temporal-test-only' } });
    fireEvent.change(confirmation, { target: { value: 'otro-test-only' } });
    fireEvent.submit(form);
    expect(
      await screen.findByText(
        'Comprueba que la nueva contraseña tenga al menos 4 caracteres y que coincida con la confirmación.',
      ),
    ).toBeTruthy();
    expect(reset).not.toHaveBeenCalled();
    fireEvent.change(confirmation, { target: { value: 'temporal-test-only' } });
    fireEvent.submit(form);
    expect(
      (screen.getByRole('button', { name: 'Guardando…' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(reset).toHaveBeenCalledWith('family', {
      action: 'reset_password',
      currentPassword: 'actual-test-only',
      password: 'temporal-test-only',
    });
    await act(async () => {
      pending.resolve();
      await pending.promise;
    });
    expect(await screen.findByText(/Contraseña guardada/)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Historial' }));
    expect(
      screen.getByText(
        'Aportación enviada en representación · Ada Administradora → Mariana',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Contenido de álbum organizado en representación · Ada Administradora → Mariana',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/\/api\/v1|audit-id/)).toBeNull();
  });

  it('prepara un archivo desde la biblioteca y lo incorpora solo al confirmar', async () => {
    vi.spyOn(api, 'listMedia').mockResolvedValue({
      items: [],
      nextCursor: null,
    });
    vi.spyOn(api, 'takeoutInbox').mockResolvedValue({
      available: false,
      storageReady: true,
      sources: [],
      active: null,
    });
    vi.spyOn(api, 'mediaManagement').mockResolvedValue({
      originals: 0,
      bytes: 0,
      jobs: [],
    });
    const upload = vi.spyOn(api, 'uploadTakeoutFolder').mockResolvedValue({
      id: 'preparation',
      preview: {
        photos: 1,
        videos: 0,
        media: 1,
        unmatchedMedia: 1,
        ambiguous: 0,
      },
    });
    const confirm = vi
      .spyOn(api, 'confirmTakeoutFolder')
      .mockResolvedValue({ id: 'preparation' });
    show('/library', {
      state: 'authenticated',
      user: {
        id: 'test',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    expect(
      await screen.findByRole('heading', { name: 'Fotografías' }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: 'Subir contenido' }));
    const file = new File(['bytes'], 'synthetic.png', { type: 'image/png' });
    fireEvent.change(await screen.findByLabelText('Seleccionar archivos'), {
      target: { files: [file] },
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Analizar archivos' }),
      );
    });
    expect(
      await screen.findByText(/1 fotos y 0 vídeos compatibles/),
    ).toBeTruthy();
    expect(upload.mock.calls[0]?.[0].get('file:synthetic.png')).toEqual(file);
    expect(confirm).not.toHaveBeenCalled();
    expect(
      (
        screen.getByRole('radio', {
          name: 'Solo en Fotografías',
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Iniciar importación' }),
      );
    });
    expect(confirm).toHaveBeenCalledWith('preparation', { tagIds: [] });
  });
  it('pagina la biblioteca y abre el visor con navegación entre elementos', async () => {
    const first: MediaItem = {
      revision: 0,
      id: 'media-a',
      kind: 'photo',
      mime: 'image/png',
      title: 'Foto sintética',
      originalName: 'a.png',
      size: 1024,
      capturedAt: '2025-01-15T12:00:00Z',
      localTime: null,
      archived: null,
      description: null,
      width: 64,
      height: 48,
      durationSeconds: null,
      processingStatus: 'ready',
      camera: null,
      captureSource: null,
      hasLocation: false,
      favorite: false,
      trashedAt: null,
      modifiedAt: null,
      conflicts: [],
    };
    const second: MediaItem = {
      ...first,
      id: 'media-b',
      title: 'Otra foto',
      capturedAt: null,
    };
    vi.spyOn(api, 'mediaTimeline').mockResolvedValue({
      months: [],
      undated: 0,
    });
    const cursor = {
      id: first.id,
      sortAt: '2025-01-15T12:00:00Z',
      period: '2025-01',
      captureTime: '2025-01-15T12:00:00',
    };
    const listMedia = vi
      .spyOn(api, 'listMedia')
      .mockResolvedValueOnce({ items: [first], nextCursor: cursor })
      .mockRejectedValueOnce(
        new ApiError(
          429,
          'RATE_LIMITED',
          'Espera antes de volver a intentarlo.',
        ),
      )
      .mockResolvedValueOnce({ items: [second], nextCursor: null });
    vi.spyOn(api, 'getMedia').mockImplementation(async (id) =>
      id === first.id ? first : second,
    );
    vi.spyOn(api, 'listOrganization').mockResolvedValue({
      breadcrumbs: [],
      nextOffset: null,
      items: [
        {
          id: 'travel',
          name: 'Viaje',
          description: null,
          coverId: null,
          count: 0,
          kind: 'album',
          folderId: null,
          customCoverId: null,
          path: [],
          folderCount: 0,
          albumCount: 0,
          createdAt: '2025-01-01T00:00:00Z',
          updatedAt: '2025-01-01T00:00:00Z',
        },
      ],
    });
    vi.spyOn(api, 'mediaReferences').mockResolvedValue([]);
    const membership = vi.spyOn(api, 'mediaAlbumDetails').mockResolvedValue([]);
    const add = vi.spyOn(api, 'addToAlbums').mockImplementation(async () => {
      membership.mockResolvedValue([{ id: 'travel', name: 'Viaje' }]);
    });
    const addFromAlbum = vi.spyOn(api, 'changeAlbumItems').mockResolvedValue();
    show('/library', {
      state: 'authenticated',
      user: {
        id: 'test',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Cargar más' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Espera antes',
    );
    expect(screen.getByRole('link', { name: 'Foto sintética' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar carga' }));
    expect(
      await screen.findByRole('heading', { name: 'Sin fecha conocida' }),
    ).toBeTruthy();
    expect(screen.getByText('Has llegado al final.')).toBeTruthy();
    expect(listMedia).toHaveBeenLastCalledWith(
      cursor,
      expect.any(AbortSignal),
      'library',
      undefined,
      {},
      undefined,
      'all',
    );
    fireEvent.click(screen.getByRole('link', { name: 'Foto sintética' }));
    expect(
      await screen.findByRole('heading', { name: 'Foto sintética' }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Información' }));
    expect(screen.getByText('64 × 48')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Organización' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Viaje' }));
    fireEvent.click(screen.getByRole('button', { name: 'Añadir a 1 álbum' }));
    expect(await screen.findByRole('link', { name: 'Viaje' })).toBeTruthy();
    expect(add).toHaveBeenCalledWith(['travel'], [first.id]);
    membership.mockResolvedValue([]);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(
      await screen.findByRole('heading', { name: 'Otra foto' }),
    ).toBeTruthy();

    expect(
      screen
        .getByRole('tab', { name: 'Organización' })
        .getAttribute('aria-selected'),
    ).toBe('true');
    const unchecked = await screen.findByRole<HTMLInputElement>('checkbox', {
      name: 'Viaje',
    });
    expect(unchecked.checked).toBe(false);
    expect(screen.queryByRole('link', { name: 'Viaje' })).toBeNull();
    const pending = deferred<void>();
    add.mockReturnValueOnce(pending.promise);
    fireEvent.click(unchecked);
    fireEvent.click(screen.getByRole('button', { name: 'Añadir a 1 álbum' }));
    expect(add).toHaveBeenLastCalledWith(['travel'], [second.id]);

    membership.mockResolvedValue([{ id: 'travel', name: 'Viaje' }]);
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    await screen.findByRole('heading', { name: 'Foto sintética' });
    membership.mockResolvedValue([{ id: 'travel', name: 'Viaje' }]);

    await screen.findByRole('link', { name: 'Viaje' });
    membership.mockClear();
    await act(async () => pending.resolve());
    expect(membership).not.toHaveBeenCalled();
    expect(screen.queryByText('1 archivo añadido a 1 álbum.')).toBeNull();

    const lateRead = deferred<{ id: string; name: string }[]>();
    membership.mockReturnValueOnce(lateRead.promise);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await screen.findByRole('heading', { name: 'Otra foto' });

    await waitFor(() =>
      expect(membership).toHaveBeenCalledWith(
        second.id,
        expect.any(AbortSignal),
      ),
    );
    const signal = membership.mock.lastCall?.[1];
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    await screen.findByRole('heading', { name: 'Foto sintética' });

    await screen.findByRole('link', { name: 'Viaje' });
    await act(async () =>
      lateRead.resolve([{ id: 'old', name: 'Álbum de otra foto' }]),
    );
    expect(signal?.aborted).toBe(true);
    expect(
      screen.queryByRole('link', { name: 'Álbum de otra foto' }),
    ).toBeNull();

    cleanup();
    const album = {
      id: 'travel',
      name: 'Viaje',
      description: null,
      coverId: null,
      count: 0,
    };
    vi.spyOn(api, 'getAlbum').mockResolvedValue(album);
    listMedia.mockImplementation(
      async (_cursor, _signal, _view, _album, _search, exclude) => ({
        items: exclude === album.id ? [first] : [],
        nextCursor: null,
      }),
    );
    show('/library?album=travel&add=1', {
      state: 'authenticated',
      user: {
        id: 'test',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    fireEvent.click(
      await screen.findByRole('checkbox', { name: 'Foto sintética' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Añadir 1 al álbum' }));
    expect(
      await screen.findByText('Se añadió un archivo al álbum.'),
    ).toBeTruthy();
    expect(addFromAlbum).toHaveBeenLastCalledWith(album.id, 'add', [first.id]);
  });
});
