import type {
  GpsAuditKind,
  GpsAuditPage,
  MapSettings,
  MapStatus,
  MediaBounds,
  MediaLocation,
  MediaSearch,
  PhotoPlace,
  PlaceLabel,
  PlaceMatch,
} from '@photos/shared';
import type { createSession } from './session.js';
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

export function placesClient({
  authenticated,
  contextualUrl,
}: ReturnType<typeof createSession>) {
  return {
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
  };
}
