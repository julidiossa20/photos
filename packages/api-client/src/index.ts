import type {
  AccountSession,
  Album,
  AlbumInput,
  AlbumOrigin,
  AlbumUpdate,
  AndroidTokens,
  ApiFailure,
  ApplicationAccount,
  ApplicationId,
  FamilyPermissionChange,
  FamilyPermissionPage,
  FamilyRole,
  FamilyStatus,
  FileIntegrity,
  FolderInput,
  FolderReference,
  FolderUpdate,
  GpsAuditKind,
  GpsAuditPage,
  Login,
  ManagedAccount,
  MapSettings,
  MapStatus,
  MediaBounds,
  MediaCursor,
  MediaDerivative,
  MediaItem,
  MediaLocation,
  MediaManagement,
  MediaOrganization,
  MediaPage,
  MediaSearch,
  MediaTag,
  MediaTagPage,
  MediaTimeline,
  MediaTimelineScope,
  MediaUpdate,
  MediaView,
  MetadataBatch,
  MetadataBatchResult,
  MetadataReview,
  OrganizationMove,
  OrganizationPage,
  OrganizationQuery,
  PasswordChange,
  PhotoGroupInput,
  PhotoGroupPage,
  PhotoMatches,
  PhotoPlace,
  PlaceLabel,
  PlaceMatch,
  Registration,
  ReviewResult,
  ReviewSummary,
  ReviewUpdate,
  StorageOverview,
  TagRemovalPreview,
  TakeoutDestinations,
  TakeoutEntries,
  TakeoutInbox,
  TakeoutJob,
  TakeoutPreview,
  UserProfile,
} from '@photos/shared';
import { createWebSession } from './web-session.js';

function geographicParameters(
  filters: MediaSearch,
  extra: Record<string, string> = {},
) {
  const query = new URLSearchParams(extra);
  for (const [field, value] of Object.entries(filters)) {
    if (value !== undefined) query.set(field, String(value));
  }
  return query;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public requestId?: string,
    public issues?: NonNullable<ApiFailure['error']['issues']>,
  ) {
    super(message);
  }
}
const httpMessages: Partial<Record<number, string>> = {
  400: 'Revisa los datos introducidos y vuelve a intentarlo.',
  401: 'Tu sesión ha caducado. Vuelve a iniciar sesión.',
  403: 'Tu cuenta no tiene permiso para esta acción.',
  404: 'El elemento ya no está disponible.',
  413: 'La solicitud es demasiado grande. Prueba con un archivo más pequeño.',
  422: 'Revisa los datos introducidos y vuelve a intentarlo.',
  429: 'Se han enviado demasiadas solicitudes. Espera un momento.',
  502: 'El servidor no está disponible en este momento.',
  503: 'El servidor no está disponible en este momento.',
  504: 'El servidor tardó demasiado en responder. Vuelve a intentarlo.',
};
export interface SecureTokenStore {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
}
export type Authentication =
  | { kind: 'web' }
  | { kind: 'android'; store: SecureTokenStore };
interface ClientOptions {
  baseUrl: string;
  auth: Authentication;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export function createApi({
  baseUrl,
  auth,
  timeoutMs = 8000,
  fetch: fetcher = globalThis.fetch,
}: ClientOptions) {
  let accessToken: string | undefined;
  let refreshInFlight: Promise<void> | undefined;
  let sessionVersion = 0;
  let familyContext: string | undefined;
  let familyRequests = new AbortController();
  let changes: Promise<void> = Promise.resolve();
  const base = baseUrl.replace(/\/+$/, '');
  const webSession =
    auth.kind === 'web' ? createWebSession(base, timeoutMs) : undefined;

  function contextualUrl(path: string) {
    if (!familyContext) return base + path;
    return (
      base +
      path +
      (path.includes('?') ? '&' : '?') +
      new URLSearchParams({ _context: familyContext })
    );
  }

  async function send<T>(
    path: string,
    options: RequestInit = {},
    signal?: AbortSignal,
    deadline = timeoutMs,
    parse?: (response: Response) => Promise<T>,
  ): Promise<T> {
    const timeout = AbortSignal.timeout(deadline);
    const headers = new Headers(options.headers);
    if (
      options.body !== undefined &&
      !(options.body instanceof FormData) &&
      !headers.has('Content-Type')
    )
      headers.set('Content-Type', 'application/json');
    if (
      auth.kind === 'web' &&
      options.method &&
      !['GET', 'HEAD', 'OPTIONS'].includes(options.method)
    )
      headers.set('X-CSRF-Protection', '1');
    if (
      auth.kind === 'android' &&
      accessToken &&
      /^\/(?:users|media|albums|takeout|family|auth\/sessions)(?:[/?]|$)/.test(
        path,
      )
    ) {
      headers.set('Authorization', `Bearer ${accessToken}`);
    }
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const response = await fetcher(base + path, {
      ...options,
      headers,
      credentials: auth.kind === 'web' ? 'same-origin' : 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: requestSignal,
    }).catch((error: unknown) => {
      if (requestSignal.aborted && requestSignal.reason === timeout.reason)
        throw new ApiError(
          408,
          'REQUEST_TIMEOUT',
          'El servidor tardó demasiado en responder. Vuelve a intentarlo.',
        );
      if (!requestSignal.aborted && error instanceof TypeError)
        throw new ApiError(
          503,
          'NETWORK_ERROR',
          'No pudimos conectar con el servidor. Vuelve a intentarlo.',
        );
      throw error;
    });
    if (!response.ok) {
      const body: Partial<ApiFailure> | null = await response
        .json()
        .catch(() => null);
      throw new ApiError(
        response.status,
        body?.error?.code ?? 'HTTP_ERROR',
        body?.error?.message ??
          httpMessages[response.status] ??
          'No se pudo completar la solicitud.',
        body?.error?.requestId,
        body?.error?.issues,
      );
    }
    return response.status === 204
      ? (undefined as T)
      : parse
        ? parse(response)
        : (response.json() as Promise<T>);
  }

  function post<T>(
    action: string,
    body?: Login | Registration | { refreshToken: string },
  ) {
    return send<T>(`/auth/${auth.kind}/${action}`, {
      method: 'POST',
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  function exclusive<T>(
    operation: () => Promise<T>,
    requireLock = false,
  ): Promise<T> {
    const run = changes.then(() =>
      webSession ? webSession.run(operation, requireLock) : operation(),
    );
    changes = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function acceptTokens(tokens: AndroidTokens) {
    if (auth.kind !== 'android') return;
    try {
      await auth.store.set(tokens.refreshToken);
      accessToken = tokens.accessToken;
    } catch (error) {
      accessToken = undefined;
      await auth.store.clear().catch(() => undefined);
      await post<void>('logout', { refreshToken: tokens.refreshToken }).catch(
        () => undefined,
      );
      throw error;
    }
  }

  function restartSession() {
    return new ApiError(401, 'SESSION_REOPEN', 'Vuelve a iniciar sesión.');
  }

  function rejectedBeforeRotation(error: unknown) {
    return error instanceof ApiError && [401, 403, 429].includes(error.status);
  }

  function renew(version: number) {
    refreshInFlight ??= exclusive(async () => {
      if (version !== sessionVersion) return;
      if (auth.kind === 'web') {
        if (typeof window !== 'undefined' || globalThis.navigator?.locks) {
          try {
            await send<UserProfile>('/users/me');
            return;
          } catch (error) {
            if (!(error instanceof ApiError) || error.status !== 401)
              throw error;
          }
        }
        if (webSession?.isPending()) throw restartSession();
        webSession?.markPending(true);
        try {
          await post<void>('refresh');
        } catch (error) {
          if (rejectedBeforeRotation(error)) {
            webSession?.markPending(false);
            throw error;
          }
          // The server may have committed the rotation before the response was lost.
          await post<void>('logout').catch(() => undefined);
          throw restartSession();
        }
        webSession?.markPending(false);
      } else {
        const refreshToken = await auth.store.get();
        if (!refreshToken)
          throw new ApiError(401, 'UNAUTHORIZED', 'Inicia sesión.');
        // A restart while this request is in flight must never replay the old token.
        await auth.store.clear();
        accessToken = undefined;
        let tokens: AndroidTokens;
        try {
          tokens = await post<AndroidTokens>('refresh', { refreshToken });
        } catch (error) {
          if (rejectedBeforeRotation(error)) {
            if (error instanceof ApiError && error.status !== 401) {
              await auth.store.set(refreshToken);
            }
            throw error;
          }
          await post<void>('logout', { refreshToken }).catch(() => undefined);
          throw restartSession();
        }
        await acceptTokens(tokens);
      }
      sessionVersion++;
    }, true).finally(() => {
      refreshInFlight = undefined;
    });
    return refreshInFlight;
  }

  async function authenticated<T>(
    path: string,
    options: RequestInit,
    signal?: AbortSignal,
    deadline?: number,
    parse?: (response: Response) => Promise<T>,
  ) {
    const version = sessionVersion;
    if (familyContext && path !== '/family') {
      const headers = new Headers(options.headers);
      headers.set('X-Photos-Context', familyContext);
      options = { ...options, headers };
      signal = signal
        ? AbortSignal.any([signal, familyRequests.signal])
        : familyRequests.signal;
    }
    try {
      return await send<T>(path, options, signal, deadline, parse);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
    }
    signal?.throwIfAborted();
    await waitFor(renew(version), signal);
    return send<T>(path, options, signal, deadline, parse);
  }

  return {
    applicationAccounts: (signal?: AbortSignal) =>
      authenticated<ApplicationAccount[]>(
        '/auth/applications/accounts',
        {},
        signal,
      ),
    setApplicationAccess: (
      userId: string,
      application: ApplicationId,
      enabled: boolean,
    ) =>
      authenticated<void>(
        `/auth/applications/accounts/${encodeURIComponent(userId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ application, enabled }),
        },
      ),
    home<T>(
      path: '' | `/${string}` | `?${string}`,
      options: RequestInit = {},
      signal?: AbortSignal,
    ) {
      return authenticated<T>(`/home${path}`, options, signal);
    },
    homeRecipeImageUrl(id: string) {
      return contextualUrl(`/home/recipes/${encodeURIComponent(id)}/image`);
    },
    homeLedgerUrl(
      month: string,
      filters: { country?: string; currency?: string } = {},
    ) {
      return `${baseUrl}/home/ledger.csv?${new URLSearchParams({ month, ...(filters.country ? { country: filters.country } : {}), ...(filters.currency ? { currency: filters.currency } : {}), ...(familyContext ? { _context: familyContext } : {}) })}`;
    },
    documents<T>(
      path: '' | `/${string}` | `?${string}`,
      options: RequestInit = {},
      signal?: AbortSignal,
      deadline = 120_000,
    ) {
      return authenticated<T>(`/documents${path}`, options, signal, deadline);
    },
    documentUrl(id: string, asset: 'original' | `pages/${number}`) {
      const context = familyContext
        ? `?_context=${encodeURIComponent(familyContext)}`
        : '';
      return `${baseUrl}/documents/${encodeURIComponent(id)}/${asset}${context}`;
    },
    suspendFamilyRequests() {
      familyRequests.abort();
    },
    setFamilyContext(context?: string) {
      if (familyContext === context) return;
      familyRequests.abort();
      familyRequests = new AbortController();
      familyContext = context;
    },
    familyModeAccounts: (q: string, signal?: AbortSignal) =>
      authenticated<{ id: string; name: string; email: string }[]>(
        `/family/mode/accounts?${new URLSearchParams({ q })}`,
        {},
        signal,
      ),
    familyAccounts: (signal?: AbortSignal) =>
      authenticated<{
        registrationEnabled: boolean;
        registrationAllowed: boolean;
        counts: {
          contributions: number;
          removals: number;
          unorganized: number;
        };
        accounts: {
          id: string;
          name: string;
          email: string;
          role: FamilyRole | null;
          accepted: boolean;
          installationRole: 'ADMIN' | 'USER';
          protected: boolean;
          state: 'pending' | 'active' | 'suspended' | 'rejected';
          lastAccess: string | null;
        }[];
        history: {
          id: string;
          action: string;
          createdAt: string;
          actor: string | null;
          target: string | null;
          targetId?: string | null;
        }[];
      }>('/family/accounts', {}, signal),
    setFamilyRegistration: (enabled: boolean) =>
      authenticated<void>('/family/registration', {
        method: 'PATCH',
        body: JSON.stringify({ enabled }),
      }),
    updateFamilyAccount: (
      id: string,
      action:
        | { action: 'approve'; role: FamilyRole }
        | { action: 'suspend' | 'reactivate' | 'reject' | 'close_sessions' }
        | {
            action: 'reset_password';
            password: string;
            currentPassword: string;
          },
    ) =>
      authenticated<void>(`/family/accounts/${encodeURIComponent(id)}`, {
        method: 'POST',
        body: JSON.stringify(action),
      }),
    familyMemberPermissions: (id: string, signal?: AbortSignal, offset = 0) =>
      authenticated<FamilyPermissionPage>(
        `/family/accounts/${encodeURIComponent(id)}/access${offset ? `?offset=${offset}` : ''}`,
        {},
        signal,
      ),
    setFamilyMemberPermissions: (
      id: string,
      changes: FamilyPermissionChange[],
    ) =>
      authenticated<void>(`/family/accounts/${encodeURIComponent(id)}/access`, {
        method: 'PATCH',
        body: JSON.stringify({ changes, confirm: true }),
      }),
    folderPermissions: (id: string, signal?: AbortSignal) =>
      authenticated<
        {
          id: string;
          name: string;
          email: string;
          level: FamilyPermissionChange['level'];
        }[]
      >(`/family/folders/${encodeURIComponent(id)}/access`, {}, signal),
    setFolderPermissions: (id: string, changes: FamilyPermissionChange[]) =>
      authenticated<void>(`/family/folders/${encodeURIComponent(id)}/access`, {
        method: 'PATCH',
        body: JSON.stringify({ changes, confirm: true }),
      }),
    setFamilyMode: (admin: boolean, userId?: string) =>
      authenticated<void>('/family/mode', {
        method: 'PATCH',
        body: JSON.stringify({ admin, userId }),
      }),
    myFamilyContributions: (before?: string, signal?: AbortSignal) =>
      authenticated<{
        items: {
          id: string;
          title: string;
          state: 'pending' | 'published' | 'rejected';
          kind: 'photo' | 'video' | null;
          ready: boolean;
          submittedAt: string;
        }[];
        next: string | null;
      }>(
        '/family/my-contributions' +
          (before ? `?before=${encodeURIComponent(before)}` : ''),
        {},
        signal,
      ),

    familyTree: (signal?: AbortSignal) =>
      authenticated<{
        folders: { id: string; parentId: string | null; name: string }[];
        albums: {
          id: string;
          folderId: string | null;
          name: string;
          smart: boolean;
        }[];
      }>('/family/tree', {}, signal),
    familyContributions: (
      before?: string,
      signal?: AbortSignal,
      filters?: { person?: string; from?: string; processing?: string },
    ) =>
      authenticated<{
        items: {
          id: string;
          title: string | null;
          kind: 'photo' | 'video';
          author: string | null;
          ready: boolean;
          submittedAt: string;
          suggestedFolders: string[];
          processingStatus: string | null;
        }[];
        next: string | null;
      }>(
        '/family/contributions?' +
          new URLSearchParams(
            Object.entries({ ...filters, before }).filter(
              (entry): entry is [string, string] => Boolean(entry[1]),
            ),
          ),
        {},
        signal,
      ),
    contributionPreview: (id: string, video = false, thumbnail = false) =>
      contextualUrl(
        '/family/contributions/' +
          encodeURIComponent(id) +
          '/preview' +
          (thumbnail ? '?thumbnail=1' : video ? '?video=1' : ''),
      ),
    destinationAudience: (
      folders: string[],
      albums: string[],
      signal?: AbortSignal,
    ) =>
      authenticated<{ viewers: number; organizers: number }>(
        '/family/destinations/audience',
        {
          method: 'POST',
          body: JSON.stringify({ folders, albums }),
        },
        signal,
      ),
    resolveContributions: (action: {
      ids: string[];
      action: 'approve' | 'reject';
      folders?: string[];
      albums?: string[];
    }) =>
      authenticated<void>('/family/contributions/review', {
        method: 'POST',
        body: JSON.stringify({ ...action, confirm: true }),
      }),
    familyStatus: (signal?: AbortSignal) =>
      authenticated<FamilyStatus>('/family', {}, signal),
    requestRemoval: (id: string) =>
      authenticated<void>(`/media/${encodeURIComponent(id)}/request-removal`, {
        method: 'POST',
      }),
    familyPreview: (
      collection: 'my-removals' | 'my-contributions' | 'removals',
      id: string,
      kind: 'thumbnail' | 'photo' | 'video',
    ) =>
      contextualUrl(
        '/family/' +
          collection +
          '/' +
          encodeURIComponent(id) +
          '/preview' +
          (kind === 'thumbnail'
            ? '?thumbnail=1'
            : kind === 'video'
              ? '?video=1'
              : ''),
      ),
    myRemovals: (signal?: AbortSignal) =>
      authenticated<
        {
          id: string;
          title: string;
          state: 'pending' | 'rejected' | 'resolved';
          hidden: boolean;
          kind: 'photo' | 'video' | null;
          requestedAt: string;
        }[]
      >('/family/my-removals', {}, signal),
    familyRemovals: (signal?: AbortSignal) =>
      authenticated<
        {
          id: string;
          title: string;
          requester: string | null;
          kind: 'photo' | 'video' | null;
          hidden: boolean;
          referenceCount: number;
          requestedAt: string;
        }[]
      >('/family/removals', {}, signal),
    removalReferences: (id: string, signal?: AbortSignal) =>
      authenticated<{
        folders: (FolderReference & { folderId: string | null })[];
        albums: (FolderReference & { folderId: string | null })[];
      }>(`/family/removals/${encodeURIComponent(id)}/references`, {}, signal),
    resolveRemoval: (
      id: string,
      body: {
        action: 'reject' | 'resolve' | 'trash';
        folders?: string[];
        albums?: string[];
        rehome?: string[];
        keepHidden?: boolean;
      },
    ) =>
      authenticated<void>(`/family/removals/${encodeURIComponent(id)}`, {
        method: 'POST',
        body: JSON.stringify({ ...body, confirm: true }),
      }),
    shareFamilyPhotos: (photos: string[], folders: string[]) =>
      authenticated<void>('/family/references', {
        method: 'POST',
        body: JSON.stringify({ photos, folders, confirm: true }),
      }),
    changeFamilyRole: (id: string, role: FamilyRole) =>
      authenticated<void>(`/family/members/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      }),
    register: (body: Registration) => post<void>('register', body),
    login: (body: Login) =>
      exclusive(async () => {
        if (auth.kind === 'android')
          await acceptTokens(await post<AndroidTokens>('login', body));
        else {
          await post<void>('login', body);
          webSession?.markPending(false);
        }
        sessionVersion++;
      }),
    logout: () =>
      exclusive(async () => {
        if (auth.kind === 'android') {
          const refreshToken = await auth.store.get();
          if (refreshToken) await post<void>('logout', { refreshToken });
          accessToken = undefined;
          await auth.store.clear();
        } else {
          await post<void>('logout');
          webSession?.markPending(false);
        }
        sessionVersion++;
      }),
    me: (signal?: AbortSignal) =>
      authenticated<UserProfile>('/users/me', {}, signal),
    changePassword: (body: PasswordChange) =>
      authenticated<void>('/users/me/password', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    managedAccounts: (signal?: AbortSignal) =>
      authenticated<ManagedAccount[]>('/users/admin/accounts', {}, signal),
    resetAccountPassword: (id: string, body: PasswordChange) =>
      authenticated<void>(
        `/users/admin/accounts/${encodeURIComponent(id)}/reset`,
        { method: 'POST', body: JSON.stringify(body) },
      ),
    listMedia(
      cursor?: MediaCursor,
      signal?: AbortSignal,
      view: MediaView = 'library',
      albumId?: string,
      search: MediaSearch = {},
      excludeAlbumId?: string,
      timeline?: MediaTimelineScope,
      options?: {
        only?: string[];
        limit?: number;
        importId?: string;
        folderId?: string;
        unorganized?: boolean;
      },
    ) {
      const query = new URLSearchParams({
        limit: String(options?.limit ?? 24),
      });
      if (options?.only) query.set('only', options.only.join(','));
      if (view !== 'library') query.set('view', view);
      if (albumId) query.set('album', albumId);
      if (excludeAlbumId) query.set('excludeAlbum', excludeAlbumId);
      if (timeline) query.set('timeline', timeline);
      if (options?.unorganized) query.set('unorganized', '1');
      if (options?.folderId) query.set('folder', options.folderId);
      if (options?.importId) query.set('import', options.importId);
      for (const [field, value] of Object.entries(search)) {
        if (value !== undefined) query.set(field, String(value));
      }
      if (cursor) {
        query.set('sortAt', cursor.sortAt);
        query.set('cursorId', cursor.id);
        if (cursor.period) query.set('cursorPeriod', cursor.period);
        if (cursor.captureTime !== undefined)
          query.set('cursorCapture', cursor.captureTime);
      }
      return authenticated<MediaPage>(`/media?${query}`, {}, signal);
    },
    mediaTimeline: (signal?: AbortSignal) =>
      authenticated<MediaTimeline>('/media/timeline', {}, signal),
    reviewSummary: (signal?: AbortSignal) =>
      authenticated<ReviewSummary>('/media/review/summary', {}, signal),
    nextReview: (after?: string) =>
      authenticated<{ id: string | null }>(
        `/media/review/next${after ? `?after=${encodeURIComponent(after)}` : ''}`,
        {},
      ),
    saveReviewPosition: (id: string) =>
      authenticated<void>('/media/review/resume', {
        method: 'PATCH',
        body: JSON.stringify({ id }),
      }),
    updateReview: (update: ReviewUpdate) =>
      authenticated<ReviewResult>('/media/review/status', {
        method: 'POST',
        body: JSON.stringify(update),
      }),
    listTags: (q = '', offset = 0, signal?: AbortSignal) =>
      authenticated<MediaTagPage>(
        `/media/tags?${new URLSearchParams({ q, offset: String(offset) })}`,
        {},
        signal,
      ),
    saveTag: (name: string, id?: string) =>
      authenticated<MediaTag>(
        id ? `/media/tags/${encodeURIComponent(id)}` : '/media/tags',
        {
          method: id ? 'PATCH' : 'POST',
          body: JSON.stringify({ name }),
        },
      ),
    previewTagRemoval: (id: string, signal?: AbortSignal) =>
      authenticated<TagRemovalPreview>(
        `/media/tags/${encodeURIComponent(id)}/removal`,
        {},
        signal,
      ),
    removeTag: (id: string, confirmation: string) =>
      authenticated<void>(
        `/media/tags/${encodeURIComponent(id)}/remove`,
        {
          method: 'POST',
          body: JSON.stringify({ confirmation }),
        },
        undefined,
        60_000,
      ),
    mediaReferences: (id: string, signal?: AbortSignal) =>
      authenticated<
        {
          id: string;
          kind: 'folder' | 'album';
          path: { id: string; name: string }[];
          smart: boolean;
          canRemove: boolean;
        }[]
      >(`/media/${encodeURIComponent(id)}/references`, {}, signal),
    mediaOrigin: (id: string, signal?: AbortSignal) =>
      authenticated<{
        importedAt: string | null;
        sources: {
          id: string;
          originalName: string | null;
          relativePath: string | null;
          importedAt: string | null;
          captureSource: string | null;
          actor: string | null;
          approver: string | null;
          approvedAt: string | null;
          mime: string | null;
          sha256: string | null;
          method: string;
          importId: string | null;
        }[];
      }>(`/media/${encodeURIComponent(id)}/origin`, {}, signal),
    setFolderReference: (
      id: string,
      folder: string,
      action: 'add' | 'remove',
      signal?: AbortSignal,
    ) =>
      authenticated<void>(
        `/media/${encodeURIComponent(id)}/folder-reference`,
        {
          method: 'POST',
          body: JSON.stringify({ folder, action }),
        },
        signal,
      ),
    mediaActivity: (id: string, offset: number, signal?: AbortSignal) =>
      authenticated<{
        items: {
          id: string;
          at: string;
          actor: string | null;
          action: string;
          fields: string[];
          changes: Record<string, { before: unknown; after: unknown }> | null;
        }[];
        next: number | null;
      }>(
        `/media/${encodeURIComponent(id)}/activity?offset=${offset}`,
        {},
        signal,
      ),
    mediaAccess: (id: string, signal?: AbortSignal) =>
      authenticated<
        {
          id: string;
          name: string;
          administrator: boolean;
          visible: boolean;
          hidden: boolean;
          pending: boolean;
          folders: { id: string; name: string; level: 'view' | 'organize' }[];
        }[]
      >(`/media/${encodeURIComponent(id)}/access`, {}, signal),
    mediaOrganization: (id: string, signal?: AbortSignal) =>
      authenticated<MediaOrganization>(
        `/media/${encodeURIComponent(id)}/metadata`,
        {},
        signal,
      ),
    reviewMetadata: (ids: string[]) =>
      authenticated<MetadataReview>('/media/metadata/review', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      }),
    applyMetadataBatch: (batch: MetadataBatch) =>
      authenticated<MetadataBatchResult>(
        '/media/metadata/batch',
        { method: 'POST', body: JSON.stringify(batch) },
        undefined,
        60_000,
      ),
    listAlbums: (signal?: AbortSignal) =>
      authenticated<Album[]>('/albums', {}, signal),
    listSearchAlbums: (offset: number, signal?: AbortSignal) =>
      authenticated<Album[]>(`/albums?manual=1&offset=${offset}`, {}, signal),
    listOrganization: (
      filters: OrganizationQuery = {},
      signal?: AbortSignal,
    ) => {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(filters)) {
        if (value !== undefined) query.set(key, String(value));
      }
      return authenticated<OrganizationPage>(
        `/albums/organization?${query}`,
        {},
        signal,
      );
    },
    createFolder: (data: FolderInput) =>
      authenticated<{ id: string }>('/albums/folders', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    updateFolder: (id: string, data: FolderUpdate) =>
      authenticated<void>(`/albums/folders/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    removeFolder: (id: string, folderId?: string | null) =>
      authenticated<void>(`/albums/folders/${encodeURIComponent(id)}/remove`, {
        method: 'POST',
        body: JSON.stringify({ confirm: id, folderId }),
      }),
    moveOrganization: (data: OrganizationMove) =>
      authenticated<void>('/albums/organization/move', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    addToAlbums: (albumIds: string[], mediaIds: string[]) =>
      authenticated<void>('/albums/organization/memberships', {
        method: 'POST',
        body: JSON.stringify({ albumIds, mediaIds }),
      }),
    mediaAlbums: (id: string, signal?: AbortSignal) =>
      authenticated<string[]>(
        `/media/${encodeURIComponent(id)}/albums`,
        {},
        signal,
      ),
    mediaAlbumDetails: (id: string, signal?: AbortSignal) =>
      authenticated<FolderReference[]>(
        `/media/${encodeURIComponent(id)}/albums?details=1`,
        {},
        signal,
      ),
    listAlbumOrigins: (signal?: AbortSignal) =>
      authenticated<AlbumOrigin[]>('/albums/origins', {}, signal),
    createAlbumFromOrigin: ({ jobId, folder }: AlbumOrigin) =>
      authenticated<Album>('/albums/origins', {
        method: 'POST',
        body: JSON.stringify({
          jobId,
          folder,
          name: folder.trim().slice(0, 120),
        }),
      }),
    getAlbum: (id: string, signal?: AbortSignal) =>
      authenticated<Album>(`/albums/${encodeURIComponent(id)}`, {}, signal),
    createAlbum: (data: AlbumInput) =>
      authenticated<Album>('/albums', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    updateAlbum: (id: string, data: AlbumUpdate) =>
      authenticated<Album>(`/albums/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    changeAlbumItems: (
      id: string,
      action: 'add' | 'remove',
      ids: string[],
      signal?: AbortSignal,
    ) =>
      authenticated<void>(
        `/albums/${encodeURIComponent(id)}/items`,
        {
          method: 'POST',
          body: JSON.stringify({ action, ids }),
        },
        signal,
      ),
    removeAlbum: (id: string) =>
      authenticated<void>(`/albums/${encodeURIComponent(id)}/remove`, {
        method: 'POST',
        body: JSON.stringify({ confirm: id }),
      }),
    getMedia: (id: string, signal?: AbortSignal) =>
      authenticated<MediaItem>(`/media/${encodeURIComponent(id)}`, {}, signal),
    getSimilarPhotos: (id: string, signal?: AbortSignal) =>
      authenticated<PhotoMatches>(
        `/media/${encodeURIComponent(id)}/similar`,
        {},
        signal,
      ),
    listPhotoGroups: (cursor?: string, signal?: AbortSignal) =>
      authenticated<PhotoGroupPage>(
        cursor
          ? `/media/photo-groups?cursor=${encodeURIComponent(cursor)}`
          : '/media/photo-groups',
        {},
        signal,
      ),
    createPhotoGroup: (data: PhotoGroupInput) =>
      authenticated<void>('/media/photo-groups', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    changePhotoRepresentative: (id: string, representativeId: string) =>
      authenticated<void>(`/media/photo-groups/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ representativeId }),
      }),
    removePhotoGroup: (id: string) =>
      authenticated<void>(
        `/media/photo-groups/${encodeURIComponent(id)}/remove`,
        {
          method: 'POST',
          body: JSON.stringify({ confirm: id }),
        },
      ),
    listSessions: (signal?: AbortSignal) =>
      authenticated<AccountSession[]>('/auth/sessions', {}, signal),
    revokeSession: (id: string) =>
      authenticated<void>(`/auth/sessions/${encodeURIComponent(id)}/revoke`, {
        method: 'POST',
      }),
    editMedia: (id: string, changes: MediaUpdate, signal?: AbortSignal) =>
      authenticated<MediaItem>(
        `/media/${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(changes),
        },
        signal,
      ),
    mediaManagement: (signal?: AbortSignal) =>
      authenticated<MediaManagement>('/media/management', {}, signal),
    storageOverview: (signal?: AbortSignal) =>
      authenticated<StorageOverview>('/media/storage', {}, signal),
    verifyOriginal: (id: string, signal?: AbortSignal) =>
      authenticated<{ status: FileIntegrity }>(
        `/media/${encodeURIComponent(id)}/integrity`,
        { method: 'POST' },
        signal,
        180_000,
      ),
    takeoutJob: (id: string, signal?: AbortSignal) =>
      authenticated<TakeoutJob>(
        `/takeout/history/${encodeURIComponent(id)}`,
        {},
        signal,
      ),
    takeoutInbox: (signal?: AbortSignal) =>
      authenticated<TakeoutInbox>('/takeout', {}, signal),
    takeoutHistory: (offset: number) =>
      authenticated<{ items: TakeoutJob[]; nextOffset: number | null }>(
        `/takeout/history?offset=${offset}`,
        {},
      ),
    uploadTakeoutFolder: (body: FormData, signal?: AbortSignal) =>
      authenticated<{ id: string; preview: TakeoutPreview }>(
        '/takeout/folder',
        { method: 'POST', body },
        signal,
        310_000,
      ),
    confirmTakeoutFolder: (id: string, options: TakeoutDestinations) =>
      authenticated<{ id: string }>(
        `/takeout/folder/${encodeURIComponent(id)}/confirm`,
        { method: 'POST', body: JSON.stringify(options) },
        undefined,
        310_000,
      ),
    prepareTakeoutArchives: (parts: { name: string; size: number }[]) =>
      authenticated<{ id: string }>('/takeout/archive/prepare', {
        method: 'POST',
        body: JSON.stringify({ parts }),
      }),
    uploadTakeoutArchivePart: (id: string, part: number, body: FormData) =>
      authenticated<void>(
        `/takeout/archive/${encodeURIComponent(id)}/parts/${part}`,
        { method: 'POST', body },
        undefined,
        310_000,
      ),
    analyzeTakeoutArchives: (id: string) =>
      authenticated<TakeoutPreview>(
        `/takeout/archive/${encodeURIComponent(id)}/analyze`,
        { method: 'POST' },
        undefined,
        310_000,
      ),
    confirmTakeoutArchives: (id: string, options: TakeoutDestinations) =>
      authenticated<{ id: string }>(
        `/takeout/archive/${encodeURIComponent(id)}/confirm`,
        { method: 'POST', body: JSON.stringify(options) },
        undefined,
        310_000,
      ),
    previewTakeout: (sources: string[], signal?: AbortSignal) =>
      authenticated<TakeoutPreview>(
        '/takeout/preview',
        { method: 'POST', body: JSON.stringify({ sources }) },
        signal,
        60_000,
      ),
    startTakeout: (
      sources: string[],
      options?: TakeoutDestinations & { revision?: string },
      signal?: AbortSignal,
    ) =>
      authenticated<{ id: string }>(
        '/takeout/start',
        {
          method: 'POST',
          body: JSON.stringify({ sources, ...options }),
        },
        signal,
      ),
    takeoutEntries: (id: string, offset = 0, signal?: AbortSignal) =>
      authenticated<TakeoutEntries>(
        `/takeout/${encodeURIComponent(id)}/entries?offset=${offset}`,
        {},
        signal,
      ),
    retryTakeout: (id: string, signal?: AbortSignal) =>
      authenticated<{ id: string }>(
        `/takeout/${encodeURIComponent(id)}/retry`,
        { method: 'POST' },
        signal,
      ),
    cancelTakeout: (id: string, signal?: AbortSignal) =>
      authenticated<void>(
        `/takeout/${encodeURIComponent(id)}/cancel`,
        { method: 'POST' },
        signal,
      ),
    retryMedia: (id: string, signal?: AbortSignal) =>
      authenticated<void>(
        `/media/${encodeURIComponent(id)}/retry`,
        { method: 'POST' },
        signal,
      ),
    removeMediaFromCatalog: (id: string, signal?: AbortSignal) =>
      authenticated<void>(
        `/media/${encodeURIComponent(id)}/purge`,
        {
          method: 'POST',
          body: JSON.stringify({ confirm: id }),
        },
        signal,
      ),
    listPhotoPlaces: (
      area: string,
      signal?: AbortSignal,
      filters: MediaSearch = {},
    ) =>
      authenticated<PhotoPlace[]>(
        `/media/places?${geographicParameters(filters, { area })}`,
        {},
        signal,
      ),
    mapSettings: (signal?: AbortSignal) =>
      authenticated<MapStatus>('/media/maps/settings', {}, signal),
    saveMapSettings: (settings: MapSettings) =>
      authenticated<void>('/media/maps/settings', {
        method: 'PATCH',
        body: JSON.stringify(settings),
      }),
    resolveMapLocations: () =>
      authenticated<void>('/media/maps/backfill', {
        method: 'POST',
        body: '{}',
      }),
    mapAsset: (path: string) =>
      contextualUrl(`/media/maps/asset?${new URLSearchParams({ path })}`),
    checkMapConnection: (service: 'tiles' | 'geocoding') =>
      authenticated<void>(
        `/media/maps/check?${new URLSearchParams({ service })}`,
        {},
      ),
    searchMapAddress: (q: string, signal?: AbortSignal) =>
      authenticated<PlaceMatch[]>(
        `/media/maps/search?${new URLSearchParams({ q })}`,
        {},
        signal,
      ),
    geographicBounds: (filters: MediaSearch, signal?: AbortSignal) =>
      authenticated<MediaBounds | null>(
        `/media/maps/bounds?${geographicParameters(filters)}`,
        {},
        signal,
      ),
    geographicHierarchy: (
      path: string[],
      filters: MediaSearch,
      signal?: AbortSignal,
    ) =>
      authenticated<
        { name: string; coverId: string; count: number; bounds: MediaBounds }[]
      >(
        `/media/maps/hierarchy?${geographicParameters(filters, { path: JSON.stringify(path) })}`,
        {},
        signal,
      ),
    mapLocation: (id: string, signal?: AbortSignal) =>
      authenticated<{
        location: (MediaLocation & { source: string }) | null;
        original: (MediaLocation & { source: string }) | null;
        candidates: (MediaLocation & { source: string })[];
        label: PlaceLabel | null;
        status: 'pending' | 'resolved' | 'unavailable' | 'failed' | 'unknown';
        revision: number;
      }>(`/media/${encodeURIComponent(id)}/map-location`, {}, signal),
    auditGps: (status?: GpsAuditKind, after?: string, signal?: AbortSignal) =>
      authenticated<GpsAuditPage>(
        `/media/maps/gps-audit?${new URLSearchParams({
          ...(status ? { status } : {}),
          ...(after ? { after } : {}),
        })}`,
        {},
        signal,
      ),
    getMediaLocation: (id: string, signal?: AbortSignal) =>
      authenticated<MediaLocation | null>(
        `/media/${encodeURIComponent(id)}/location`,
        {},
        signal,
      ),
    mediaUrl: (id: string, variant: 'original' | MediaDerivative) =>
      contextualUrl(
        `/media/${encodeURIComponent(id)}/${variant === 'original' ? variant : `derivatives/${variant}`}`,
      ),
    async getDerivative(
      id: string,
      kind: MediaDerivative,
      signal?: AbortSignal,
    ) {
      return authenticated<Blob>(
        `/media/${encodeURIComponent(id)}/derivatives/${kind}`,
        {},
        signal,
        undefined,
        (response) => response.blob(),
      );
    },
    uploadFile: (
      file: File,
      uploadId: string,
      signal?: AbortSignal,
      folders: string[] = [],
    ) =>
      authenticated<
        { id: string; snapshotPending: boolean } | { pending: true }
      >(
        '/media/upload' +
          (folders.length
            ? `?${new URLSearchParams(folders.map((id) => ['folder', id]))}`
            : ''),
        {
          method: 'POST',
          body: file,
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Photos-Filename': encodeURIComponent(file.name),
            'X-Photos-Upload-Id': uploadId,
            'X-Photos-Size': String(file.size),
          },
        },
        signal,
        310_000,
      ),
  };
}

function waitFor<T>(work: Promise<T>, signal?: AbortSignal) {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}
