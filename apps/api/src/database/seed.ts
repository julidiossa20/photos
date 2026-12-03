import { registerSchema } from '@photos/shared';
import { readConfig } from '../config/env.js';
import { hashPassword } from '../modules/auth/password.js';
import { insertUserIfAbsent } from '../modules/users/repository.js';
import { makeDataSource } from './data-source.js';

const config = readConfig();
if (config.NODE_ENV !== 'development')
  throw new Error('Seed disponible solo en desarrollo');
const { email, name, password } = registerSchema.parse({
  email: process.env.SEED_EMAIL,
  name: process.env.SEED_NAME,
  password: process.env.SEED_PASSWORD,
});
const db = await makeDataSource(config).initialize();
try {
  await insertUserIfAbsent(db, {
    name,
    email,
    passwordHash: await hashPassword(password),
  });
  console.log('Seed de usuario aplicado');
} finally {
  await db.destroy();
}
