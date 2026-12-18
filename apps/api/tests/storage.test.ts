import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config/env.js';
import { makeDataSource } from '../src/database/data-source.js';
import {
  openOriginal,
  saveOriginal,
} from '../src/modules/storage/originals.js';
import {
  checkVolume,
  cleanTemporaries,
  initializeVolume,
  type StorageSettings,
} from '../src/modules/storage/volume.js';

vi.mock(import('node:fs/promises'), async (load) => {
  const actual = await load();
  return { ...actual, link: vi.fn(actual.link) };
});

const libraryId = randomUUID();
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=',
  'base64',
);
const alternatePng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAANSURBVBhXY2Bg+P8fAAMCAf/Jsq3uAAAAAElFTkSuQmCC',
  'base64',
);
const jpeg = Buffer.from(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD896KKK/1TPhz/2Q==',
  'base64',
);

function box(type: string, payload: Buffer) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(payload.length + 8);
  header.write(type, 4);
  return Buffer.concat([header, payload]);
}

const brands = Buffer.from('6d7034320000000069736f6d', 'hex');
const mp4 = Buffer.concat([
  box('ftyp', brands),
  box('mdat', Buffer.from('sample')),
  box('moov', box('free', Buffer.alloc(0))),
]);

let settings: StorageSettings;
let workspace: string;

function save(data: Buffer, owner: string = libraryId) {
  return saveOriginal(settings, {
    libraryId: owner,
    input: Readable.from([data]),
  });
}

beforeEach(async () => {
  workspace = await fs.mkdtemp(
    join(await fs.realpath(tmpdir()), 'photos-storage-'),
  );
  const root = join(workspace, 'volume');
  await fs.mkdir(root);
  settings = { root, volumeId: randomUUID(), maxBytes: 32 * 1024 * 1024 };
});

afterEach(async () => {
  vi.clearAllMocks();
  await fs.rm(workspace, { recursive: true, force: true });
});

describe('volumen multimedia', () => {
  it('rechaza un volumen ausente, vacío o de otra instalación', async () => {
    const absent = { ...settings, root: join(workspace, 'absent') };
    await expect(checkVolume(absent)).rejects.toMatchObject({
      code: 'STORAGE_UNAVAILABLE',
    });
    await expect(initializeVolume(absent)).rejects.toMatchObject({
      code: 'STORAGE_UNAVAILABLE',
    });
    await expect(save(png)).rejects.toMatchObject({
      code: 'STORAGE_UNAVAILABLE',
    });
    expect(await fs.readdir(settings.root)).toEqual([]);
    await initializeVolume(settings);
    await initializeVolume(settings);
    const wrong = { ...settings, volumeId: randomUUID() };
    await expect(checkVolume(wrong)).rejects.toMatchObject({
      code: 'STORAGE_UNAVAILABLE',
    });
    await expect(initializeVolume(wrong)).rejects.toMatchObject({
      code: 'STORAGE_UNAVAILABLE',
    });
    await checkVolume(settings);
    const unmounted = { ...settings, requireMount: true };
    await expect(checkVolume(unmounted)).rejects.toMatchObject({
      code: 'STORAGE_UNAVAILABLE',
    });
    await expect(initializeVolume(unmounted)).rejects.toMatchObject({
      code: 'STORAGE_UNAVAILABLE',
    });
  });

  it('limpia exclusivamente temporales propios durante mantenimiento', async () => {
    await initializeVolume(settings);
    const root = join(settings.root, 'temporary');
    const own = await fs.mkdtemp(join(root, 'write-'));
    await fs.writeFile(join(own, 'data'), png);
    const foreign = await fs.mkdtemp(join(root, 'foreign-'));
    const suspicious = await fs.mkdtemp(join(root, 'write-'));
    await fs.writeFile(join(suspicious, 'unknown'), png);
    expect(await cleanTemporaries(settings)).toBe(1);
    expect(new Set(await fs.readdir(root))).toEqual(
      new Set([foreign, suspicious].map((path) => path.slice(root.length + 1))),
    );
  });

  it('usa readiness para validar el volumen configurado sin exponer rutas', async () => {
    const config = readConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://test:test@localhost/photos_test',
      JWT_SECRET: randomBytes(32).toString('base64url'),
      WEB_ORIGINS: 'http://localhost:5173',
      LOG_LEVEL: 'silent',
      MEDIA_ROOT: settings.root,
      MEDIA_VOLUME_ID: settings.volumeId,
    });
    const db = makeDataSource(config);
    vi.spyOn(db, 'query').mockResolvedValue([{ family: true }]);
    const { app } = createApp(config, db);
    const response = await request(app).get('/api/v1/ready').expect(503);
    expect(response.body.error.code).toBe('NOT_READY');
    expect(response.text).not.toContain(settings.root);
    await initializeVolume(settings);
    await request(app).get('/api/v1/ready').expect(200);
  });
});

describe('originales', () => {
  beforeEach(async () => initializeVolume(settings));

  it.each([
    ['image/jpeg', jpeg],
    ['image/png', png],
    ['video/mp4', mp4],
  ] as const)(
    'conserva los bytes de %s y devuelve su SHA-256',
    async (mime, data) => {
      const result = await save(data);
      const sha256 = createHash('sha256').update(data).digest('hex');
      expect(result).toEqual({
        mime,
        sha256,
        size: data.length,
        reused: false,
        key: `originals/${libraryId}/${sha256.slice(0, 2)}/${sha256}`,
      });
      const original = await openOriginal(settings, libraryId, sha256);
      expect(original.size).toBe(data.length);
      expect(await buffer(original.stream)).toEqual(data);
    },
  );

  it('publica una sola vez bajo concurrencia y separa bibliotecas y contenidos', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => save(png)),
    );
    expect(results.filter((item) => !item.reused)).toHaveLength(1);
    expect(new Set(results.map((item) => item.key)).size).toBe(1);
    const original = await save(png);
    expect(original.reused).toBe(true);
    const otherOwner = await save(png, randomUUID());
    expect(otherOwner.sha256).toBe(original.sha256);
    expect(otherOwner.key).not.toBe(original.key);
    expect(otherOwner.reused).toBe(false);
    expect((await save(alternatePng)).key).not.toBe(original.key);
  });

  it('verifica el contenido de un original existente sin sobrescribirlo', async () => {
    const original = await save(png);
    const path = join(settings.root, original.key);
    const changed = Buffer.alloc(png.length, 42);
    await fs.writeFile(path, changed);
    await expect(save(png)).rejects.toMatchObject({
      code: 'ORIGINAL_CONFLICT',
    });
    expect(await fs.readFile(path)).toEqual(changed);
  });

  it('recibe un MP4 grande en fragmentos y verifica su tamaño sin acumular el cuerpo', async () => {
    const chunk = Buffer.alloc(1024 * 1024, 41);
    const ftyp = box('ftyp', brands);
    const moov = box('moov', box('free', Buffer.alloc(0)));
    const mdat = Buffer.alloc(8);
    mdat.writeUInt32BE(24 * chunk.length + 8);
    mdat.write('mdat', 4);
    const expected = createHash('sha256').update(ftyp).update(mdat);
    function* chunks() {
      yield ftyp;
      yield mdat;
      for (let index = 0; index < 24; index++) {
        expected.update(chunk);
        yield chunk;
      }
      yield moov;
    }
    const result = await saveOriginal(settings, {
      libraryId,
      input: Readable.from(chunks()),
      expectedBytes:
        ftyp.length + mdat.length + 24 * chunk.length + moov.length,
    });
    expect(result.sha256).toBe(expected.update(moov).digest('hex'));
    expect(result.mime).toBe('video/mp4');
  });

  it('rechaza firmas falsas, truncamientos, tamaños incorrectos y el límite de bytes', async () => {
    for (const data of [
      Buffer.from('unsupported media'),
      jpeg.subarray(0, -2),
      png.subarray(0, -1),
      mp4.subarray(0, -1),
    ]) {
      await expect(save(data)).rejects.toMatchObject({ code: 'INVALID_MEDIA' });
    }
    await expect(
      saveOriginal(settings, {
        libraryId,
        input: Readable.from([png]),
        expectedBytes: png.length + 1,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_MEDIA' });
    await expect(
      saveOriginal(
        { ...settings, maxBytes: png.length - 1 },
        {
          libraryId,
          input: Readable.from([png]),
        },
      ),
    ).rejects.toMatchObject({ code: 'MEDIA_TOO_LARGE' });
    expect(await fs.readdir(join(settings.root, 'temporary'))).toEqual([]);
    expect(await fs.readdir(join(settings.root, 'originals'))).toEqual([]);
  });

  it('retira el temporal si la entrada se interrumpe o se cancela', async () => {
    async function* interrupted() {
      yield png.subarray(0, 20);
      throw new Error('transfer interrupted');
    }
    await expect(
      saveOriginal(settings, {
        libraryId,
        input: Readable.from(interrupted()),
      }),
    ).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE' });
    const controller = new AbortController();
    const input = new PassThrough();
    const started = once(input, 'resume');
    const saving = saveOriginal(settings, {
      libraryId,
      input,
      signal: controller.signal,
    });
    const rejection = expect(saving).rejects.toMatchObject({
      code: 'STORAGE_ABORTED',
    });
    input.write(png.subarray(0, 20));
    await started;
    controller.abort();
    await rejection;
    expect(await fs.readdir(join(settings.root, 'temporary'))).toEqual([]);
  });

  it.each([
    ['EACCES', 'STORAGE_UNAVAILABLE'],
    ['ENOSPC', 'STORAGE_FULL'],
    ['EDQUOT', 'STORAGE_FULL'],
  ])(
    'limpia el temporal si la publicación devuelve %s',
    async (code, expected) => {
      vi.mocked(fs.link).mockRejectedValueOnce(
        Object.assign(new Error(), { code }),
      );
      await expect(save(png)).rejects.toMatchObject({ code: expected });
      expect(await fs.readdir(join(settings.root, 'temporary'))).toEqual([]);
      expect((await save(png)).reused).toBe(false);
    },
  );

  it('rechaza identificadores maliciosos, enlaces de carpeta y originales ausentes', async () => {
    const sha256 = createHash('sha256').update(png).digest('hex');
    await expect(save(png, '../external')).rejects.toMatchObject({
      code: 'INVALID_STORAGE_KEY',
    });
    await expect(
      openOriginal(settings, libraryId, '../external'),
    ).rejects.toMatchObject({ code: 'INVALID_STORAGE_KEY' });
    await expect(
      openOriginal(settings, libraryId, sha256),
    ).rejects.toMatchObject({ code: 'ORIGINAL_NOT_FOUND' });
    const external = join(workspace, 'external');
    await fs.mkdir(external);
    await fs.symlink(
      external,
      join(settings.root, 'originals', libraryId),
      'junction',
    );
    await expect(save(png)).rejects.toMatchObject({
      code: 'STORAGE_UNAVAILABLE',
    });
    expect(await fs.readdir(external)).toEqual([]);
  });
});
