import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export async function withScratchIndex<T>(
  use: (index: DatabaseSync) => Promise<T>,
) {
  const temporary = await mkdtemp(join(tmpdir(), 'photos-index-'));
  const filename = join(temporary, 'index.db');
  try {
    const index = new DatabaseSync(filename);
    try {
      index.exec('PRAGMA journal_mode = OFF; PRAGMA cache_size = -4096;');
      return await use(index);
    } finally {
      index.close();
    }
  } finally {
    await rm(filename, { force: true });
    await rmdir(temporary);
  }
}
