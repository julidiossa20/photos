import { mkdir, open, opendir, realpath, rename } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { inspectDirectory, openRegularFile } from '../storage/volume.js';
import {
  digest,
  hash,
  readArtifact,
  readPortableJson,
} from './portable-files.js';

const header = z.strictObject({
  version: z.literal(1),
  scope: z.literal('ecosystem'),
  contents: z.tuple([
    z.literal('authentication'),
    z.literal('photos'),
    z.literal('documents'),
    z.literal('home'),
  ]),
});
const artifact = z.strictObject({
  path: z
    .string()
    .max(800)
    .refine((path) => {
      if (path === 'postgres.dump') return true;
      return (
        path.startsWith('volume/') &&
        path
          .split('/')
          .every(
            (part) =>
              /^[a-zA-Z0-9._-]{1,160}$/.test(part) &&
              part !== '.' &&
              part !== '..',
          )
      );
    }),
  bytes: z.number().int().nonnegative(),
  sha256: hash,
});
type Artifact = z.infer<typeof artifact>;
const originalPath =
  /^volume\/originals\/[0-9a-f-]{36}\/[0-9a-f]{2}\/([0-9a-f]{64})$/;

export async function assertCatalogFiles(
  db: DataSource,
  volume: string,
  dev: number,
) {
  let owner: string | null = null;
  let sha: string | null = null;
  for (;;) {
    const rows: { owner_id: string; sha256: string; size_bytes: string }[] =
      await db.query(
        `SELECT owner_id,sha256,size_bytes FROM public.media_objects
       WHERE $1::uuid IS NULL OR (owner_id,sha256)>($1::uuid,$2::char(64))
       ORDER BY owner_id,sha256 LIMIT 512`,
        [owner, sha],
      );
    if (!rows.length) return;
    for (const row of rows) {
      const path = join(
        volume,
        'originals',
        row.owner_id,
        row.sha256.slice(0, 2),
      );
      await inspectDirectory(join(volume, 'originals'), dev);
      await inspectDirectory(join(volume, 'originals', row.owner_id), dev);
      await inspectDirectory(path, dev);
      const opened = await openRegularFile(join(path, row.sha256), dev);
      await opened.handle.close();
      if (BigInt(opened.size) !== BigInt(row.size_bytes))
        throw new Error(
          `Tamaño distinto en un original del catálogo: ${row.sha256}`,
        );
      owner = row.owner_id;
      sha = row.sha256;
    }
  }
}

function inside(parent: string, child: string) {
  const sub = relative(parent, child);
  return (
    !sub || (!isAbsolute(sub) && sub !== '..' && !sub.startsWith(`..${sep}`))
  );
}

async function newDestination(path: string, ...sources: string[]) {
  const parent = await realpath(dirname(resolve(path)));
  const target = join(parent, relative(dirname(resolve(path)), resolve(path)));
  if (
    sources.some((source) => inside(source, target) || inside(target, source))
  )
    throw new Error(
      'Elige un directorio nuevo separado de los datos de origen.',
    );
  await mkdir(target, { mode: 0o700 });
  return target;
}

async function checkDump(path: string) {
  const { handle } = await openRegularFile(
    path,
    (await inspectDirectory(dirname(path))).dev,
  );
  try {
    const prefix = Buffer.alloc(5);
    await handle.read(prefix, 0, prefix.length, 0);
    if (prefix.toString('ascii') !== 'PGDMP')
      throw new Error('Se requiere un dump PostgreSQL en formato custom.');
  } finally {
    await handle.close();
  }
}

async function* files(
  root: string,
  device: number,
  prefix = '',
): AsyncGenerator<string> {
  const directory = join(root, prefix);
  await inspectDirectory(directory, device);
  for await (const entry of await opendir(directory)) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    artifact.shape.path.parse(`volume/${path}`);
    if (entry.isDirectory()) yield* files(root, device, path);
    else if (entry.isFile()) yield path;
    else throw new Error(`Entrada no regular en el volumen: ${path}`);
  }
}

function ensureOriginal(entry: Artifact) {
  const expected = originalPath.exec(entry.path)?.[1];
  if (expected && expected !== entry.sha256)
    throw new Error(`Original alterado: ${entry.path}`);
}

export async function exportEcosystem(
  volumePath: string,
  dumpPath: string,
  destination: string,
) {
  const volume = await realpath(volumePath);
  const dump = await realpath(dumpPath);
  const { dev } = await inspectDirectory(volume);
  const marker = await openRegularFile(join(volume, '.photos-volume'), dev);
  await marker.handle.close();
  await checkDump(dump);
  const root = await newDestination(destination, volume, dump);
  const manifest = await open(join(root, 'manifest.partial'), 'wx', 0o600);
  let count = 0;
  try {
    const format = header.parse({
      version: 1,
      scope: 'ecosystem',
      contents: ['authentication', 'photos', 'documents', 'home'],
    });
    await manifest.writeFile(`${JSON.stringify(format)}\n`);
    async function append(
      path: string,
      input: Awaited<ReturnType<typeof readArtifact>>,
    ) {
      const target = join(root, ...path.split('/'));
      await mkdir(dirname(target), { recursive: true, mode: 0o700 });
      const result = artifact.parse({ path, ...(await digest(input, target)) });
      ensureOriginal(result);
      await manifest.writeFile(`${JSON.stringify(result)}\n`);
      count++;
    }
    await append(
      'postgres.dump',
      (
        await openRegularFile(dump, (await inspectDirectory(dirname(dump))).dev)
      ).handle.createReadStream(),
    );
    for await (const path of files(volume, dev))
      await append(`volume/${path}`, await readArtifact(volume, path, dev));
    await manifest.sync();
  } finally {
    await manifest.close();
  }
  await rename(join(root, 'manifest.partial'), join(root, 'manifest.ndjson'));
  return { version: 1, scope: 'ecosystem', files: count };
}

async function* entries(root: string, dev: number) {
  let first = true;
  const seen = new Set<string>();
  for await (const value of readPortableJson(
    root,
    dev,
    'manifest.ndjson',
    8192,
  )) {
    if (first) {
      header.parse(value);
      first = false;
      continue;
    }
    const entry = artifact.parse(value);
    if (seen.has(entry.path)) throw new Error(`Ruta repetida: ${entry.path}`);
    seen.add(entry.path);
    ensureOriginal(entry);
    yield entry;
  }
  if (first || !seen.has('postgres.dump') || !seen.has('volume/.photos-volume'))
    throw new Error('Faltan el dump o el marcador del volumen.');
  for await (const path of files(join(root, 'volume'), dev))
    if (!seen.has(`volume/${path}`))
      throw new Error(`Archivo fuera del manifiesto: ${path}`);
}

function match(expected: Artifact, actual: { bytes: number; sha256: string }) {
  if (actual.bytes !== expected.bytes || actual.sha256 !== expected.sha256)
    throw new Error(`Archivo incompleto o alterado: ${expected.path}`);
}

export async function verifyEcosystem(source: string) {
  const root = await realpath(source);
  const { dev } = await inspectDirectory(root);
  let count = 0;
  for await (const entry of entries(root, dev)) {
    match(entry, await digest(await readArtifact(root, entry.path, dev)));
    count++;
  }
  await checkDump(join(root, 'postgres.dump'));
  return { version: 1, scope: 'ecosystem', files: count };
}

export async function unpackEcosystem(source: string, destination: string) {
  const root = await realpath(source);
  const { dev } = await inspectDirectory(root);
  const checked = await verifyEcosystem(root);
  const target = await newDestination(destination, root);
  const marker = await open(join(target, 'restore.partial'), 'wx', 0o600);
  await marker.close();
  for await (const entry of entries(root, dev)) {
    const path = join(target, ...entry.path.split('/'));
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    match(entry, await digest(await readArtifact(root, entry.path, dev), path));
  }
  for (const directory of ['originals', 'temporary'])
    await mkdir(join(target, 'volume', directory), {
      recursive: true,
      mode: 0o700,
    });
  await rename(join(target, 'restore.partial'), join(target, 'restore.ready'));
  return checked;
}
