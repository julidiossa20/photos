import type { EntityManager } from 'typeorm';
import { currentFamily } from '../family/scope.js';

type Action =
  | 'referenceAdded'
  | 'referenceRemoved'
  | 'groupCreated'
  | 'groupRepresentative'
  | 'groupRemoved';

export async function recordMediaActivity(
  manager: EntityManager,
  owner: string,
  media: string[],
  action: Action,
  before:
    | string
    | { id: string; name: string; kind: 'folder' | 'album' }
    | null,
  after: string | { id: string; name: string; kind: 'folder' | 'album' } | null,
  actor = currentFamily()?.authenticated ?? owner,
) {
  if (!media.length) return;
  await manager.query(
    `INSERT INTO public.media_metadata_history (id, owner_id, media_id, actor_id, changes)
      SELECT gen_random_uuid(), $1, photo, $3, $4 FROM unnest($2::uuid[]) photo`,
    [owner, media, actor, { [action]: { before, after } }],
  );
}
