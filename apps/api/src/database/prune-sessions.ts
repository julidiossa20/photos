import { LessThanOrEqual } from 'typeorm';
import type { DataSource } from 'typeorm';
import { sessions } from '../modules/auth/entities.js';

const retentionMs = 7 * 24 * 60 * 60 * 1000;

export async function pruneSessions(
  db: DataSource,
  { apply, now = new Date() }: { apply: boolean; now?: Date },
) {
  const cutoff = new Date(now.getTime() - retentionMs);
  const repository = db.getRepository(sessions);
  const where = { expiresAt: LessThanOrEqual(cutoff) };
  if (!apply) return { cutoff, candidates: await repository.countBy(where) };

  const result = await repository.delete(where);
  return { cutoff, deleted: result.affected ?? 0 };
}
