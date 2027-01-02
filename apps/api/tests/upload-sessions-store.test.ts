import { createHash, randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  initializeVolume,
  type StorageSettings,
} from '../src/modules/storage/volume.js';
import {
  appendChunk,
  digestStaged,
  removeStaged,
} from '../src/modules/uploads/store.js';

let settings: StorageSettings;
let workspace: string;

beforeEach(async () => {
  workspace = await fs.mkdtemp(
    join(await fs.realpath(tmpdir()), 'photos-upload-sessions-'),
  );
  const root = join(workspace, 'volume');
  await fs.mkdir(root);
  settings = { root, volumeId: randomUUID(), maxBytes: 32 * 1024 * 1024 };
  await initializeVolume(settings);
});

afterEach(async () => {
  await fs.rm(workspace, { recursive: true, force: true });
});

describe('fragmentos de cargas reanudables', () => {
  it('reanuda desde el desplazamiento y descarta bytes no confirmados', async () => {
    const id = randomUUID();
    const data = randomBytes(300);
    expect(
      await appendChunk(
        settings,
        id,
        0,
        100,
        Readable.from([data.subarray(0, 100)]),
      ),
    ).toMatchObject({ stored: 100 });
    // A retried chunk at the confirmed offset replaces partial bytes after it.
    await appendChunk(settings, id, 100, 200, Readable.from([randomBytes(50)]));
    expect(
      await appendChunk(
        settings,
        id,
        100,
        200,
        Readable.from([data.subarray(100)]),
      ),
    ).toMatchObject({ stored: 200 });
    expect(await digestStaged(settings, id, 300)).toBe(
      createHash('sha256').update(data).digest('hex'),
    );
    expect(await digestStaged(settings, id, 301)).toBeUndefined();
    await removeStaged(settings, id);
    expect(await digestStaged(settings, id, 300)).toBeUndefined();
  });

  it('rechaza más bytes de los declarados sin conservarlos', async () => {
    const id = randomUUID();
    await appendChunk(settings, id, 0, 10, Readable.from([randomBytes(10)]));
    await expect(
      appendChunk(settings, id, 10, 5, Readable.from([randomBytes(8)])),
    ).rejects.toMatchObject({ status: 400, code: 'UPLOAD_LENGTH_MISMATCH' });
    expect(await digestStaged(settings, id, 10)).toBeDefined();
  });

  it('conserva lo recibido cuando el cliente se desconecta', async () => {
    const id = randomUUID();
    let reads = 0;
    // The disconnection happens only after the first block was consumed.
    const input = new Readable({
      read() {
        if (reads++ === 0) this.push(randomBytes(40));
        else this.destroy(new Error('aborted'));
      },
    });
    const result = await appendChunk(settings, id, 0, 100, input);
    expect(result.stored).toBe(40);
    expect(result.interrupted).toBeInstanceOf(Error);
  });

  it('indica que hay que reiniciar si el temporal desapareció', async () => {
    expect(
      await appendChunk(settings, randomUUID(), 10, 5, Readable.from([])),
    ).toEqual({ stored: 0, lost: true });
  });
});
