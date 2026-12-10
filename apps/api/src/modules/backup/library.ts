import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import {
  lstat,
  mkdir,
  open,
  opendir,
  realpath,
  rename,
} from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { openOriginal } from '../storage/originals.js';
import {
  checkVolume,
  ensureDirectory,
  inspectDirectory,
  openRegularFile,
  type StorageSettings,
  syncDirectory,
} from '../storage/volume.js';

const uuid = z.uuid();
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const artifact = z.strictObject({
  path: z
    .string()
    .regex(
      /^(?:catalog\.ndjson|originals\/[0-9a-f]{64}|metadata\/[0-9a-f-]{36}\.json|sources\/[0-9a-f-]{36}\/[0-9a-f]{64}\.json)$/,
    ),
  bytes: z.number().int().nonnegative(),
  sha256: hash,
});
const header = z.strictObject({ version: z.literal(1), ownerId: uuid });
const rows = [
  [
    'media',
    'SELECT id, sha256, metadata, sort_at, favorite, trashed_at, mime, size_bytes FROM media JOIN media_objects USING (owner_id, sha256) WHERE owner_id = $1 ORDER BY id',
  ],
  [
    'album',
    'SELECT id, name, description, cover_id FROM albums WHERE owner_id = $1 ORDER BY id',
  ],
  [
    'membership',
    'SELECT album_id, media_id FROM album_media WHERE owner_id = $1 ORDER BY album_id, media_id',
  ],
  [
    'source',
    'SELECT id, media_id, source_key, metadata, private_tags FROM media_sources WHERE owner_id = $1 ORDER BY id',
  ],
  [
    'import',
    'SELECT id, fingerprint, status, summary, updated_at FROM import_jobs WHERE owner_id = $1 ORDER BY id',
  ],
  [
    'entry',
    'SELECT job_id, part, source_path, sidecar_key, media_id, status, entry_kind, result, error_code FROM import_entries WHERE owner_id = $1 ORDER BY job_id, part, source_path',
  ],
] as const;

async function digest(input: Readable, destination?: string) {
  const checksum = createHash('sha256');
  let bytes = 0;
  if (destination) {
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        checksum.update(chunk);
        bytes += chunk.length;
        done(null, chunk);
      },
    });
    await pipeline(
      input,
      meter,
      createWriteStream(destination, { flags: 'wx', mode: 0o600, flush: true }),
    );
  } else {
    for await (const chunk of input) {
      checksum.update(chunk);
      bytes += chunk.length;
    }
  }
  return { bytes, sha256: checksum.digest('hex') };
}

async function readArtifact(root: string, key: string, dev: number) {
  const segments = key.split('/');
  let folder = root;
  for (const segment of segments.slice(0, -1)) {
    folder = join(folder, segment);
    await inspectDirectory(folder, dev);
  }
  return (
    await openRegularFile(join(root, ...segments), dev)
  ).handle.createReadStream();
}

export async function exportLibrary(
  db: DataSource,
  storage: StorageSettings,
  ownerId: string,
  location: string,
) {
  const owner = uuid.parse(ownerId);
  const requested = resolve(location);
  const root = resolve(
    await realpath(dirname(requested)),
    relative(dirname(requested), requested),
  );
  const parent = await inspectDirectory(dirname(root));
  const within = relative(await realpath(storage.root), root);
  if (
    !within ||
    (!isAbsolute(within) && within !== '..' && !within.startsWith(`..${sep}`))
  )
    throw new Error('Elige un destino fuera del volumen multimedia.');
  const sourceDev = await checkVolume(storage);
  await mkdir(root, { mode: 0o700 });
  for (const folder of ['originals', 'metadata', 'sources'])
    await ensureDirectory(join(root, folder), parent.dev);
  const staging = join(root, 'manifest.partial');
  const manifest = await open(staging, 'wx', 0o600);
  let count = 0;
  const record = async (
    path: string,
    result: { bytes: number; sha256: string },
  ) => {
    await manifest.writeFile(`${JSON.stringify({ path, ...result })}\n`);
    count++;
  };
  const write = async (key: string, stream: Readable) => {
    artifact.shape.path.parse(key);
    const result = await digest(stream, join(root, key));
    if (
      key.startsWith('originals/') &&
      hash.parse(key.slice(10)) !== result.sha256
    )
      throw new Error('El original ya no coincide con su SHA-256.');
    await record(key, result);
  };
  try {
    await manifest.writeFile(
      `${JSON.stringify({ version: 1, ownerId: owner })}\n`,
    );
    const catalog = await open(join(root, 'catalog.ndjson'), 'wx', 0o600);
    try {
      await db.transaction('REPEATABLE READ', async (manager) => {
        await manager.query('SET TRANSACTION READ ONLY');
        const accounts: unknown[] = await manager.query(
          'SELECT id FROM users WHERE id = $1',
          [owner],
        );
        if (!accounts.length) throw new Error('La biblioteca no existe.');
        for (const [kind, query] of rows) {
          await manager.query(
            `DECLARE backup_rows NO SCROLL CURSOR FOR ${query}`,
            [owner],
          );
          for (;;) {
            const batch: Record<string, unknown>[] = await manager.query(
              'FETCH 32 FROM backup_rows',
            );
            if (!batch.length) break;
            for (const data of batch) {
              await catalog.writeFile(`${JSON.stringify({ kind, ...data })}\n`);
              if (kind === 'media') {
                const id = uuid.parse(data.id);
                const sha = hash.parse(data.sha256);
                await write(
                  `metadata/${id}.json`,
                  Readable.from([
                    `${JSON.stringify(data.metadata, null, 2)}\n`,
                  ]),
                );
                await write(
                  `originals/${sha}`,
                  (await openOriginal(storage, owner, sha)).stream,
                );
              }
            }
          }
          await manager.query('CLOSE backup_rows');
        }
      });
      await catalog.sync();
    } finally {
      await catalog.close();
    }
    await record(
      'catalog.ndjson',
      await digest(await readArtifact(root, 'catalog.ndjson', parent.dev)),
    );

    const sourceRoot = join(storage.root, 'sources');
    const ownerRoot = join(sourceRoot, owner);
    const ownerInfo = await lstat(ownerRoot).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      },
    );
    if (ownerInfo) {
      for (const dir of [sourceRoot, ownerRoot])
        await inspectDirectory(dir, sourceDev);
      for await (const folder of await opendir(ownerRoot)) {
        const id = uuid.parse(folder.name);
        await ensureDirectory(join(root, 'sources', id), parent.dev);
        await inspectDirectory(join(ownerRoot, id), sourceDev);
        for await (const file of await opendir(join(ownerRoot, id))) {
          const key = artifact.shape.path.parse(`sources/${id}/${file.name}`);
          await write(
            key,
            await readArtifact(
              storage.root,
              `sources/${owner}/${id}/${file.name}`,
              sourceDev,
            ),
          );
        }
        await syncDirectory(join(root, 'sources', id));
      }
    }
    await manifest.writeFile(`${JSON.stringify({ complete: count })}\n`);
    await manifest.sync();
  } finally {
    await manifest.close();
  }
  for (const folder of ['originals', 'metadata', 'sources'])
    await syncDirectory(join(root, folder));
  await rename(staging, join(root, 'manifest.ndjson'));
  await syncDirectory(root);
  return { files: count };
}

export async function verifyLibraryExport(location: string) {
  const root = resolve(location);
  const { dev } = await inspectDirectory(root);
  const input = (
    await openRegularFile(join(root, 'manifest.ndjson'), dev)
  ).handle.createReadStream();
  const lines = createInterface({ input, crlfDelay: Infinity });
  const seen = new Map<string, number>();
  let ownerId: string | undefined;
  let complete = false;
  try {
    for await (const line of lines) {
      if (line.length > 1024 || complete)
        throw new Error('Manifiesto inválido.');
      const value: unknown = JSON.parse(line);
      if (!ownerId) {
        ownerId = header.parse(value).ownerId;
        continue;
      }
      const footer = z
        .strictObject({ complete: z.number().int().nonnegative() })
        .safeParse(value);
      if (footer.success) {
        complete =
          footer.data.complete === seen.size && seen.has('catalog.ndjson');
        if (!complete) throw new Error('La exportación está incompleta.');
        continue;
      }
      const entry = artifact.parse(value);
      if (seen.has(entry.path))
        throw new Error('Artefacto duplicado en el manifiesto.');
      const result = await digest(await readArtifact(root, entry.path, dev));
      if (
        result.bytes !== entry.bytes ||
        result.sha256 !== entry.sha256 ||
        (entry.path.startsWith('originals/') &&
          entry.path.slice(10) !== result.sha256)
      )
        throw new Error('La exportación contiene un archivo dañado.');
      seen.set(entry.path, entry.bytes);
    }
    if (!complete || !ownerId)
      throw new Error('La exportación está incompleta.');
    await verifyCatalog(root, dev, ownerId, seen);
    return { files: seen.size };
  } finally {
    lines.close();
    input.destroy();
  }
}

const catalogEntry = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('media'),
    id: uuid,
    sha256: hash,
    size_bytes: z.string().regex(/^\d+$/),
  }),
  z.object({ kind: z.literal('album'), id: uuid, cover_id: uuid.nullable() }),
  z.object({ kind: z.literal('membership'), album_id: uuid, media_id: uuid }),
  z.object({ kind: z.literal('source'), media_id: uuid }),
  z.object({ kind: z.literal('import'), id: uuid }),
  z.object({
    kind: z.literal('entry'),
    job_id: uuid,
    media_id: uuid.nullable(),
    sidecar_key: z.string().nullable(),
  }),
]);

async function verifyCatalog(
  root: string,
  dev: number,
  owner: string,
  files: Map<string, number>,
) {
  const input = await readArtifact(root, 'catalog.ndjson', dev);
  const lines = createInterface({ input, crlfDelay: Infinity });
  const media = new Set<string>();
  const albums = new Set<string>();
  const jobs = new Set<string>();
  const requireReference = (valid: boolean) => {
    if (!valid) throw new Error('El catálogo tiene referencias incompletas.');
  };
  try {
    for await (const line of lines) {
      if (line.length > 16 * 1024 ** 2)
        throw new Error('Registro demasiado largo.');
      const row = catalogEntry.parse(JSON.parse(line));
      switch (row.kind) {
        case 'media':
          requireReference(
            !media.has(row.id) &&
              files.get(`originals/${row.sha256}`) === Number(row.size_bytes) &&
              files.has(`metadata/${row.id}.json`),
          );
          media.add(row.id);
          break;
        case 'album':
          requireReference(
            !albums.has(row.id) && (!row.cover_id || media.has(row.cover_id)),
          );
          albums.add(row.id);
          break;
        case 'membership':
          requireReference(albums.has(row.album_id) && media.has(row.media_id));
          break;
        case 'source':
          requireReference(media.has(row.media_id));
          break;
        case 'import':
          requireReference(!jobs.has(row.id));
          jobs.add(row.id);
          break;
        case 'entry': {
          const prefix = `sources/${owner}/${row.job_id}/`;
          const hasSidecar =
            !row.sidecar_key ||
            (row.sidecar_key.startsWith(prefix) &&
              files.has(
                `sources/${row.job_id}/${row.sidecar_key.slice(prefix.length)}`,
              ));
          requireReference(
            jobs.has(row.job_id) &&
              (!row.media_id || media.has(row.media_id)) &&
              hasSidecar,
          );
          break;
        }
      }
    }
  } finally {
    lines.close();
    input.destroy();
  }
}
