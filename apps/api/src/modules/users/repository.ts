import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { users } from './entities.js';

type NewUser = {
  name: string;
  email: string;
  passwordHash: string;
  state?: 'pending';
};

export async function insertUserIfAbsent(db: DataSource, user: NewUser) {
  const { name, email, passwordHash } = user;
  await db
    .getRepository(users)
    .createQueryBuilder()
    .insert()
    .values({
      id: randomUUID(),
      name,
      email,
      passwordHash,
      role: 'USER',
      state: user.state ?? 'active',
    })
    .orIgnore()
    .execute();
}
