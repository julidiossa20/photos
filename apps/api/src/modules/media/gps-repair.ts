import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { MediaMetadata } from '@photos/shared';
import type { DataSource } from 'typeorm';
import { maintenanceCatalog } from '../family/maintenance.js';
import { takeoutLimits } from '../imports/takeout-input.js';
import { extractMetadata } from '../metadata/extract.js';
import {
  extractLocations,
  type Location,
  locationsConflict,
  selectLocation,
} from '../metadata/location.js';
import { openOriginal, withStagedOriginal } from '../storage/originals.js';
import {
  checkVolume,
  inspectDirectory,
  openRegularFile,
  type StorageSettings,
} from '../storage/volume.js';
import { syncMetadataSnapshot } from './snapshots.js';

type CatalogItem = {
  id: string;
  sha256: string;
  revision: number;
  metadata: MediaMetadata;
  preserved: Location[];
  sidecar_keys: string[];
  removed: boolean;
};

async function sidecarLocations(
  storage: StorageSettings,
  owner: string,
  key: string,
) {
  const [scope, library, job, name, extra] = key.split('/');
  if (
    scope !== 'sources' ||
    library !== owner ||
    !job ||
    !/^[\da-f-]{36}$/.test(job) ||
    !name ||
    !/^[\da-f]{64}\.json$/.test(name) ||
    extra !== undefined
  )
    throw new Error('Ruta de origen inválida.');
  const device = await checkVolume(storage);
  const root = join(storage.root, scope);
  const directory = join(root, owner, job);
  for (const folder of [root, join(root, owner), directory])
    await inspectDirectory(folder, device);
  const { handle, size } = await openRegularFile(join(directory, name), device);
  try {
    if (size > takeoutLimits.jsonBytes)
      throw new Error('JSON de origen demasiado grande.');
    const data: unknown = JSON.parse(await handle.readFile('utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data))
      throw new Error('JSON de origen inválido.');
    return extractLocations({}, [], data as Record<string, unknown>);
  } finally {
    await handle.close();
  }
}
type Finding = {
  id: string;
  revision: number;
  sha256: string;
  result:
    | 'manual'
    | 'match'
    | 'no-gps'
    | 'ambiguous'
    | 'repairable'
    | 'unreadable';
  before: Location | null;
  after: Location | null;
  candidates?: Location[];
};

async function observe(
  storage: StorageSettings,
  owner: string,
  item: CatalogItem,
): Promise<Finding> {
  const before = item.metadata.location;
  const base = {
    id: item.id,
    revision: item.revision,
    sha256: item.sha256,
    before,
    after: before,
  };
  if (before?.source === 'user' || (!before && item.removed))
    return { ...base, result: 'manual' };
  try {
    const original = await openOriginal(storage, owner, item.sha256);
    const embedded = await withStagedOriginal(
      storage,
      {
        libraryId: owner,
        input: original.stream,
        expectedBytes: original.size,
      },
      async (staged) => {
        if (staged.sha256 !== item.sha256)
          throw new Error('SHA-256 incorrecto');
        return (await extractMetadata(staged.path)).metadata;
      },
    );
    const originalGps = selectLocation(embedded.candidates.location);
    const sidecars = [
      ...item.metadata.candidates.location,
      ...item.preserved,
    ].filter(
      ({ source }) =>
        source === 'takeout.geoData' || source === 'takeout.geoDataExif',
    );
    if (item.sidecar_keys.length > 25) return { ...base, result: 'ambiguous' };
    let invalidSidecar = false;
    for (const key of item.sidecar_keys) {
      const { values, invalid } = await sidecarLocations(storage, owner, key);
      sidecars.push(...values);
      invalidSidecar ||= invalid.length > 0;
    }
    const candidates = [
      ...new Map(
        [...embedded.candidates.location, ...sidecars].map(
          (candidate) => [JSON.stringify(candidate), candidate] as const,
        ),
      ).values(),
    ];
    if (
      embedded.invalidLocationSources?.length ||
      invalidSidecar ||
      locationsConflict(candidates) ||
      (!before && item.metadata.candidates.location.length > 0) ||
      (before &&
        !['exif', 'quicktime'].includes(before.source) &&
        originalGps &&
        locationsConflict([before, originalGps]))
    )
      return { ...base, result: 'ambiguous', candidates };
    if (!originalGps)
      return { ...base, result: before ? 'ambiguous' : 'no-gps', candidates };
    if (
      before &&
      before.latitude === originalGps.latitude &&
      before.longitude === originalGps.longitude &&
      before.altitude === originalGps.altitude &&
      before.source === originalGps.source
    )
      return { ...base, result: 'match' };
    return { ...base, result: 'repairable', after: originalGps, candidates };
  } catch {
    return { ...base, result: 'unreadable' };
  }
}

export async function reviewGpsBatch(
  db: DataSource,
  storage: StorageSettings,
  actor: string,
  after: string | null,
  limit: number,
  confirmation?: string,
) {
  const owner = await maintenanceCatalog(db, actor);
  const all: CatalogItem[] = await db.query(
    `SELECT item.id,item.sha256,item.metadata_revision AS revision,item.metadata,
      ARRAY(SELECT DISTINCT value FROM public.media_sources source
        CROSS JOIN LATERAL jsonb_array_elements(source.metadata->'candidates'->'location') value
        WHERE (source.owner_id,source.media_id)=(item.owner_id,item.id)
          AND value->>'source' IN ('takeout.geoData','takeout.geoDataExif') ORDER BY value) AS preserved,
      ARRAY(SELECT DISTINCT entry.sidecar_key FROM public.import_entries entry
        WHERE (entry.owner_id,entry.media_id)=(item.owner_id,item.id)
          AND entry.sidecar_key IS NOT NULL ORDER BY entry.sidecar_key LIMIT 26) AS sidecar_keys,
      EXISTS (SELECT 1 FROM public.media_metadata_history history
        WHERE (history.owner_id,history.media_id)=(item.owner_id,item.id)
          AND history.changes->'location'->'after' = 'null'::jsonb) AS removed
     FROM public.media item WHERE item.owner_id=$1 AND ($2::uuid IS NULL OR item.id>$2)
       AND item.trashed_at IS NULL AND item.contribution_state='published'
     ORDER BY item.id LIMIT $3`,
    [owner, after, limit + 1],
  );
  const items = all.slice(0, limit);
  const findings: Finding[] = [];
  for (const item of items) findings.push(await observe(storage, owner, item));
  const token = createHash('sha256')
    .update(JSON.stringify([owner, actor, after, limit, findings]))
    .digest('hex');
  const next = all.length > limit ? (items.at(-1)?.id ?? null) : null;
  if (!confirmation) return { findings, next, confirmation: token };
  if (token !== confirmation)
    throw new Error('El lote cambió. Vuelve a simularlo.');
  const changed: string[] = [];
  const skipped: string[] = [];
  await db.transaction(async (manager) => {
    if ((await maintenanceCatalog(manager, actor)) !== owner)
      throw new Error('Cambió la biblioteca.');
    for (const finding of findings) {
      if (
        finding.result !== 'repairable' ||
        !finding.after ||
        !finding.candidates
      )
        continue;
      const [row]: { metadata: MediaMetadata }[] = await manager.query(
        `SELECT metadata FROM public.media WHERE owner_id=$1 AND id=$2 AND metadata_revision=$3
          AND sha256=$4 AND trashed_at IS NULL AND contribution_state='published' FOR UPDATE`,
        [owner, finding.id, finding.revision, finding.sha256],
      );
      if (!row) {
        skipped.push(finding.id);
        continue;
      }
      const metadata = row.metadata;
      metadata.location = finding.after;
      metadata.candidates.location = finding.candidates;
      metadata.conflicts = metadata.conflicts.filter(
        (field) => field !== 'location',
      );
      delete metadata.invalidLocationSources;
      metadata.modifiedAt = new Date().toISOString();
      await manager.query(
        `UPDATE public.media SET metadata=$3, metadata_revision=metadata_revision+1, snapshot_pending=true WHERE owner_id=$1 AND id=$2`,
        [owner, finding.id, metadata],
      );
      await manager.query(
        `INSERT INTO public.media_metadata_history(id,owner_id,media_id,actor_id,changes)
          VALUES (gen_random_uuid(),$1,$2,$3,$4)`,
        [
          owner,
          finding.id,
          actor,
          { location: { before: finding.before, after: finding.after } },
        ],
      );
      changed.push(finding.id);
    }
  });
  const pendingSnapshots: string[] = [];
  for (const id of changed) {
    try {
      await syncMetadataSnapshot(db, storage, owner, id);
    } catch {
      pendingSnapshots.push(id);
    }
  }
  return { findings, next, changed, skipped, pendingSnapshots };
}
