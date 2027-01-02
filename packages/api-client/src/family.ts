export type UploadLimits = Record<
  'media' | 'documents' | 'folder',
  number | null
>;

import type {
  FamilyPermissionChange,
  FamilyPermissionPage,
  FamilyRole,
  FamilyStatus,
  FolderReference,
  MediaStreamLink,
} from '@photos/shared';
import type { createSession } from './session.js';
export function familyClient({
  authenticated,
  baseUrl,
  contextualUrl,
}: ReturnType<typeof createSession>) {
  return {
    familyModeAccounts: (q: string, signal?: AbortSignal) =>
      authenticated<{ id: string; name: string; email: string }[]>(
        `/family/mode/accounts?${new URLSearchParams({ q })}`,
        {},
        signal,
      ),
    familyAccounts: (signal?: AbortSignal) =>
      authenticated<{
        registrationEnabled: boolean;
        uploadLimits?: UploadLimits;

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
    setUploadLimits: (limits: UploadLimits) =>
      authenticated<void>('/family/upload-limits', {
        method: 'PATCH',
        body: JSON.stringify(limits),
      }),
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
    async familyStreamLink(
      collection:
        | 'my-removals'
        | 'my-contributions'
        | 'removals'
        | 'contributions',
      id: string,
      signal?: AbortSignal,
    ) {
      const link = await authenticated<MediaStreamLink>(
        `/family/${collection}/${encodeURIComponent(id)}/preview/video/link`,
        {},
        signal,
      );
      return {
        url: baseUrl.replace(/\/+$/, '') + link.path,
        expiresAt: Date.parse(link.expiresAt),
      };
    },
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
  };
}
