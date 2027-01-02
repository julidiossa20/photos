import type {
  Album,
  AlbumInput,
  AlbumOrigin,
  AlbumUpdate,
  FolderInput,
  FolderReference,
  FolderUpdate,
  OrganizationMove,
  OrganizationPage,
  OrganizationQuery,
} from '@photos/shared';
import type { createSession } from './session.js';
export function albumsClient({
  authenticated,
}: ReturnType<typeof createSession>) {
  return {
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
  };
}
