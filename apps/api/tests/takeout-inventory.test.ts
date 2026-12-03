import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { inspectTakeout } from '../src/modules/imports/takeout-inventory.js';

const root = 'Takeout/Google\u00a0Fotos';
const year = `${root}/Fotos del 2025`;
const named = (title: string) =>
  JSON.stringify({ title, photoTakenTime: { timestamp: '1736942400' } });
type Item = { path: string; data?: string; type?: number; wrongCrc?: boolean };
let directory: string;

async function zip(filename: string, items: Item[]) {
  const contents: Buffer[] = [];
  const headers: Buffer[] = [];
  let offset = 0;
  for (const item of items) {
    const name = Buffer.from(item.path);
    const data = Buffer.from(item.data ?? 'synthetic');
    const crc = item.wrongCrc ? 0 : crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(0x0314, 4);
    local.copy(central, 6, 4, 28);
    central.writeUInt32LE(((item.type ?? 0x8000) << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    contents.push(local, name, data);
    headers.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const central = Buffer.concat(headers);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(items.length, 8);
  end.writeUInt16LE(items.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  const path = join(directory, filename);
  await writeFile(path, Buffer.concat([...contents, central, end]));
  return path;
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'photos-takeout-'));
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('inventario Takeout de solo lectura', () => {
  it('concilia nombres Unicode, archivos de otra parte y una variante numerada', async () => {
    const first = await zip('first.zip', [
      { path: `${year}/niña.jpg` },
      {
        path: `${year}/niña.jpg.supplemental-metadata.json`,
        data: named('niña.jpg'),
      },
      { path: `${year}/sample.jpg` },
      { path: `${year}/sample(1).jpg` },
      {
        path: `${year}/sample.jpg.supplemental-metadata(1).json`,
        data: named('sample.jpg'),
      },
      { path: `${root}/Colección/clip.mp4` },
    ]);
    const second = await zip('second.zip', [
      {
        path: `${root}/Colección/clip.mp4.supplemental-metadata.json`,
        data: named('clip.mp4'),
      },
      {
        path: `${root}/Colección/metadata.json`,
        data: JSON.stringify({ title: 'Colección' }),
      },
    ]);
    await expect(inspectTakeout([first, second])).resolves.toMatchObject({
      parts: 2,
      scanned: 8,
      media: 4,
      photos: 3,
      videos: 1,
      sidecars: 3,
      matched: 3,
      annualFolders: 1,
      sourceGroups: 1,
      crossPart: 1,
      unmatchedMedia: 1,
      other: 1,
      ambiguous: 0,
    });
  });

  it('distingue ambigüedades, huérfanos y JSON inválidos en una carpeta', async () => {
    const album = join(directory, 'Google\u00a0Fotos', 'Album');
    await mkdir(album, { recursive: true });
    for (const file of ['one.png', 'two.png'])
      await writeFile(join(album, file), 'synthetic');
    await writeFile(
      join(album, 'one.png.supplemental-metadata.json'),
      named('two.png'),
    );
    await writeFile(
      join(album, 'missing.png.supplemental-metadata.json'),
      named('missing.png'),
    );
    await writeFile(join(album, 'bad.png.supplemental-metadata.json'), '{');
    await expect(
      inspectTakeout([join(directory, 'Google\u00a0Fotos')]),
    ).resolves.toMatchObject({
      media: 2,
      matched: 0,
      unmatchedMedia: 2,
      orphans: 1,
      ambiguous: 1,
      invalidJson: 1,
    });
  });

  it.each([
    { path: '../escape.png' },
    { path: `${year}/link.png`, type: 0xa000 },
    { path: `${year}/a.jpg.json`, data: named('a.jpg'), wrongCrc: true },
  ])('rechaza entradas inseguras o con integridad inválida', async (entry) => {
    const input = await zip('unsafe.zip', [entry]);
    await expect(inspectTakeout([input])).rejects.toThrow();
  });
});
