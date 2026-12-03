import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const sample = new URL('../.env.example', import.meta.url);
const target = new URL('../.env', import.meta.url);
const postgresPassword = randomBytes(24).toString('base64url');
const testPassword = randomBytes(24).toString('base64url');
const jwtSecret = randomBytes(32).toString('base64url');
const text = readFileSync(sample, 'utf8')
  .replace(/^POSTGRES_PASSWORD=.*$/m, `POSTGRES_PASSWORD=${postgresPassword}`)
  .replace('photos:REEMPLAZAR', `photos:${postgresPassword}`)
  .replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${jwtSecret}`)
  .replace(
    /^# POSTGRES_TEST_PASSWORD=.*$/m,
    `POSTGRES_TEST_PASSWORD=${testPassword}`,
  )
  .replace('photos_test:REEMPLAZAR', `photos_test:${testPassword}`);

writeFileSync(target, text, { flag: 'wx', mode: 0o600 });
console.log('Configuración local creada en .env');
