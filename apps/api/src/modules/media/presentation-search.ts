import {
  type PresentationMatch,
  type PresentationSearch,
  presentationPhotoLimit,
} from '@photos/shared';
import type { DataSource } from 'typeorm';
import { currentFamily } from '../family/scope.js';
import { mediaSearchConditions } from './search.js';
import { libraryVisibility } from './timeline.js';

type Order = 'recent' | 'oldest' | 'random';
type Bind = (value: unknown) => string;

export function favoritesSql() {
  return currentFamily()
    ? 'EXISTS (SELECT FROM public.family_favorites f WHERE f.owner_id=item.owner_id AND f.media_id=item.id AND f.user_id=family_scope.actor())'
    : 'item.favorite';
}

const monthDay = 'substr(dates.taken,6,5)';

/** SQL condition for one assistant search; every value goes through bind. */
export function presentationSearchSql(search: PresentationSearch, bind: Bind) {
  switch (search.kind) {
    case 'range':
      return `length(dates.taken)>=10 AND left(dates.taken,10) BETWEEN ${bind(search.from)} AND ${bind(search.to)}`;
    case 'recurring': {
      const from = bind(search.from);
      const to = bind(search.to);
      return `length(dates.taken)>=10 AND ${
        search.from <= search.to
          ? `${monthDay} BETWEEN ${from} AND ${to}`
          : `(${monthDay}>=${from} OR ${monthDay}<=${to})`
      }`;
    }
    case 'month':
      return `length(dates.taken)>=7 AND substr(dates.taken,6,2)=${bind(String(search.month).padStart(2, '0'))}`;
    case 'day':
      return `length(dates.taken)>=10 AND ${monthDay}=${bind(search.day)}`;
    case 'folder':
      return mediaSearchConditions({ geoFolder: search.collection }, bind).join(
        ' AND ',
      );
    case 'album':
      return `EXISTS (SELECT FROM album_media a WHERE a.owner_id=item.owner_id AND a.media_id=item.id AND a.album_id=${bind(search.collection)}::uuid)`;
    case 'tags':
      return `EXISTS (SELECT FROM media_tag_memberships m WHERE m.owner_id=item.owner_id AND m.media_id=item.id AND m.tag_id=ANY(${bind(search.tags.map((tag) => tag.id))}::uuid[]))`;
    case 'favorites':
      return favoritesSql();
    case 'manual':
      return search.q
        ? mediaSearchConditions({ q: search.q }, bind).join(' AND ')
        : 'true';
  }
}

// Same eligibility as the playback of a special presentation.
function eligiblePhotos(owner: string, condition: (bind: Bind) => string) {
  const params: unknown[] = [owner, Boolean(currentFamily())];
  const bind: Bind = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  const from = `FROM media item
 JOIN public.processing_jobs job ON (job.owner_id,job.media_id)=(item.owner_id,item.id)
 CROSS JOIN LATERAL (SELECT photos_capture_key(item.metadata) AS taken) dates
 WHERE item.owner_id=$1 AND ${libraryVisibility}
 AND item.metadata->>'kind'='photo' AND job.status='ready'
 AND ($2::boolean IS FALSE OR item.contribution_state='published')
 AND ${condition(bind)}`;
  return { from, params, bind };
}

function orderSql(order: Order, seed: string, bind: Bind) {
  if (order === 'random') return `md5(item.id::text || ${bind(seed)}),item.id`;
  return order === 'oldest'
    ? 'item.sort_at ASC,item.id'
    : 'item.sort_at DESC,item.id';
}

type Row = { id: string; taken: string | null; name: string; total: number };
const columns = `item.id, NULLIF(left(dates.taken,10),'') AS taken,
 coalesce(NULLIF(item.metadata->>'title',''), item.metadata->>'originalName', '') AS name,
 count(*) OVER()::integer AS total`;

export async function presentationMatches(
  db: DataSource,
  owner: string,
  query: {
    search: PresentationSearch;
    order: Order;
    seed: string;
    offset: number;
    limit: number;
  },
) {
  const { from, params, bind } = eligiblePhotos(owner, (b) =>
    presentationSearchSql(query.search, b),
  );
  const order = orderSql(query.order, query.seed, bind);
  const rows: Row[] = await db.query(
    `SELECT ${columns} ${from} ORDER BY ${order} LIMIT ${bind(query.limit)} OFFSET ${bind(query.offset)}`,
    params,
  );
  let total = rows[0]?.total ?? 0;
  if (!rows.length && query.offset > 0) {
    // A page past the end still reports how many matches exist.
    const counted = eligiblePhotos(owner, (b) =>
      presentationSearchSql(query.search, b),
    );
    const [count]: { total: number }[] = await db.query(
      `SELECT count(*)::integer AS total ${counted.from}`,
      counted.params,
    );
    total = count?.total ?? 0;
  }
  return {
    items: rows.map(
      ({ id, taken, name }): PresentationMatch => ({ id, taken, name }),
    ),
    total,
  };
}

/** Resolves "select every match" on the server, capped by the photo limit. */
export async function allPresentationMatches(
  db: DataSource,
  owner: string,
  query: { search: PresentationSearch; order: Order; seed: string },
) {
  const { from, params, bind } = eligiblePhotos(owner, (b) =>
    presentationSearchSql(query.search, b),
  );
  const order = orderSql(query.order, query.seed, bind);
  const rows: Row[] = await db.query(
    `SELECT ${columns} ${from} ORDER BY ${order} LIMIT ${bind(presentationPhotoLimit)}`,
    params,
  );
  const total = rows[0]?.total ?? 0;
  return {
    ids: rows.map((row) => row.id),
    total,
    truncated: total > rows.length,
  };
}

/** Orders an approved selection, dropping photos no longer eligible. */
export async function sortPresentationPhotos(
  db: DataSource,
  owner: string,
  query: { ids: string[]; order: Order; seed: string },
) {
  if (!query.ids.length) return { items: [] as PresentationMatch[] };
  const { from, params, bind } = eligiblePhotos(
    owner,
    (b) => `item.id=ANY(${b(query.ids)}::uuid[])`,
  );
  const order = orderSql(query.order, query.seed, bind);
  const rows: Row[] = await db.query(
    `SELECT ${columns} ${from} ORDER BY ${order}`,
    params,
  );
  return {
    items: rows.map(
      ({ id, taken, name }): PresentationMatch => ({ id, taken, name }),
    ),
  };
}
