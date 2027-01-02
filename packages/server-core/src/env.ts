import { existsSync } from 'node:fs';
import { isAbsolute, parse, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const envFile = fileURLToPath(new URL('../../../.env', import.meta.url));
if (process.env.NODE_ENV !== 'test' && existsSync(envFile))
  process.loadEnvFile(envFile);

const origin = z.url().refine((value) => {
  const url = URL.parse(value);
  return (
    !!url && ['http:', 'https:'].includes(url.protocol) && url.origin === value
  );
}, 'Usa un origen HTTP o HTTPS sin ruta');
const list = z.string().transform((value) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
);
export const postgresUrl = z
  .url()
  .refine((value) =>
    ['postgres:', 'postgresql:'].includes(URL.parse(value)?.protocol ?? ''),
  );
const positive = (maximum: number) =>
  z.coerce.number().int().min(1).max(maximum);
const optionalValue = (value: unknown) => (value === '' ? undefined : value);
export function isLocalProduction(origins: readonly string[]) {
  return origins.length === 1 && origins[0] === 'http://localhost:8080';
}
const schema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    HOST: z.string().default('127.0.0.1'),
    PORT: positive(65535).default(3000),
    DATABASE_URL: postgresUrl,
    DB_POOL_MAX: positive(100).default(10),
    DB_CONNECT_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(60000)
      .default(5000),
    JWT_SECRET: z
      .string()
      .min(43)
      .regex(/^[A-Za-z0-9_-]+$/)
      .refine((value) => new Set(value).size >= 12),
    JWT_ISSUER: z.string().min(1).default('photos-api'),
    JWT_AUDIENCE: z.string().min(1).default('photos-app'),
    ACCESS_TTL_SECONDS: positive(900).default(300),
    REFRESH_TTL_SECONDS: positive(7776000).default(2592000),
    WEB_ORIGINS: list.pipe(z.array(origin).min(1)),
    // Empty keeps the WebView origin; `none` disables Android clients.
    ANDROID_ORIGINS: z
      .preprocess(
        (value) =>
          value === undefined || (typeof value === 'string' && !value.trim())
            ? 'https://localhost'
            : value,
        z.string(),
      )
      .transform((value) =>
        value.trim().toLowerCase() === 'none' ? '' : value,
      )
      .pipe(list)
      .pipe(z.array(origin)),
    TRUSTED_PROXIES: list.default([]),
    MEDIA_ROOT: z.preprocess(
      optionalValue,
      z
        .string()
        .refine(
          (value) => isAbsolute(value) && resolve(value) !== parse(value).root,
          'Usa una ruta absoluta dedicada',
        )
        .transform((value) => resolve(value))
        .optional(),
    ),
    MEDIA_VOLUME_ID: z.preprocess(optionalValue, z.uuid().optional()),
    PHOTOS_PHOTON_URL: z.preprocess(
      optionalValue,
      origin
        .refine(
          (value) =>
            !['photon.komoot.io', 'nominatim.openstreetmap.org'].includes(
              new URL(value).hostname,
            ),
          'Usa una instancia privada de Photon',
        )
        .optional(),
    ),
    PHOTOS_ADMIN_EMAIL: z.preprocess(
      optionalValue,
      z
        .email()
        .max(254)
        .transform((email) => email.toLowerCase())
        .optional(),
    ),
    PHOTOS_ADMIN_PASSWORD_FILE: z.preprocess(
      optionalValue,
      z.string().refine(isAbsolute).optional(),
    ),
    PHOTOS_ADMIN_PASSWORD: z.preprocess(
      optionalValue,
      z.string().min(12).max(128).optional(),
    ),
    TAKEOUT_INBOX: z.preprocess(
      optionalValue,
      z
        .string()
        .refine(
          (value) => isAbsolute(value) && resolve(value) !== parse(value).root,
        )
        .optional(),
    ),
    TAKEOUT_INBOX_OWNER: z.preprocess(
      optionalValue,
      z
        .email()
        .transform((email) => email.toLowerCase())
        .optional(),
    ),
    MEDIA_REQUIRE_MOUNT: z
      .enum(['0', '1'])
      .default('0')
      .transform((value) => value === '1'),
    MEDIA_MAX_BYTES: positive(Number.MAX_SAFE_INTEGER).default(2 ** 31),
    DOCUMENT_MAX_BYTES: positive(512 * 1024 ** 2).default(256 * 1024 ** 2),
    MEDIA_QUOTA_BYTES: z.preprocess(
      optionalValue,
      positive(Number.MAX_SAFE_INTEGER).optional(),
    ),
    // Signed APKs served by Photos. Production uses a dedicated volume; other
    // environments fall back to `<MEDIA_ROOT>/android-releases`.
    ANDROID_RELEASES_DIR: z.preprocess(
      optionalValue,
      z
        .string()
        .refine(
          (value) => isAbsolute(value) && resolve(value) !== parse(value).root,
          'Usa una ruta absoluta dedicada',
        )
        .transform((value) => resolve(value))
        .optional(),
    ),
    // Only for deployments reachable from a private network.
    ANDROID_PUBLIC_DOWNLOAD: z.preprocess(
      optionalValue,
      z
        .enum(['true', 'false'])
        .default('false')
        .transform((value) => value === 'true'),
    ),
    // Package name every published APK must declare.
    ANDROID_APP_ID: z.preprocess(
      optionalValue,
      z
        .string()
        .regex(/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/)
        .default('dev.julidiossa.photos'),
    ),
    // Allowed signing certificates (SHA-256, hex with or without colons). When
    // empty, the signer of the current release is the only one accepted.
    ANDROID_SIGNER_SHA256: z.preprocess(
      (value) => (typeof value === 'string' ? value : ''),
      list.pipe(
        z.array(
          z
            .string()
            .transform((value) => value.replaceAll(':', '').toLowerCase())
            .pipe(z.string().regex(/^[0-9a-f]{64}$/, 'Usa huellas SHA-256')),
        ),
      ),
    ),

    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
  })
  .refine((env) => Boolean(env.MEDIA_ROOT) === Boolean(env.MEDIA_VOLUME_ID), {
    path: ['MEDIA_ROOT'],
    message: 'MEDIA_ROOT y MEDIA_VOLUME_ID se configuran juntos',
  })
  .refine(
    (env) =>
      !(env.PHOTOS_ADMIN_PASSWORD_FILE || env.PHOTOS_ADMIN_PASSWORD) ||
      Boolean(env.PHOTOS_ADMIN_EMAIL),
    {
      path: ['PHOTOS_ADMIN_EMAIL'],
      message: 'Configura el correo del administrador inicial',
    },
  )
  .refine((env) => env.ACCESS_TTL_SECONDS < env.REFRESH_TTL_SECONDS, {
    path: ['REFRESH_TTL_SECONDS'],
    message: 'Debe superar la duración del token de acceso',
  })
  .refine(
    (env) =>
      env.NODE_ENV !== 'production' ||
      isLocalProduction(env.WEB_ORIGINS) ||
      env.WEB_ORIGINS.every((value) => value.startsWith('https://')),
    {
      path: ['WEB_ORIGINS'],
      message:
        'Producción requiere HTTPS o el origen local exclusivo http://localhost:8080',
    },
  )
  .refine(
    (env) =>
      env.ANDROID_ORIGINS.every((value) => value.startsWith('https://')) &&
      env.ANDROID_ORIGINS.every((value) => !env.WEB_ORIGINS.includes(value)),
    {
      path: ['ANDROID_ORIGINS'],
      message: 'Android requiere orígenes HTTPS distintos de los web',
    },
  );

export type Config = z.infer<typeof schema>;

export function readConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(source);
  if (!result.success) {
    throw new Error(
      'Configuración inválida: ' +
        result.error.issues
          .map(
            ({ path, message }) =>
              path.join('.') +
              ': ' +
              message.replace(/^Invalid input.*$/, 'valor ausente o inválido'),
          )
          .join('; '),
    );
  }
  return result.data;
}
