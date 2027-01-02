// Local configuration of the build computer helper: <signing dir>/builder.json, readable only by
// the current user. One helper serves several Photos instances; each entry pins the identity
// (instanceId ↔ applicationId) seen when pairing (trust on first use).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { restrictToOwner, signingDir } from '../../android-env.mjs';
import { defaultRepository } from './pipeline.mjs';

export const builderConfigFormat = 'photos-android-builder';

export function builderConfigPath(env = process.env) {
  return join(signingDir(env), 'builder.json');
}

/** Normalized server URL: https origin (http only for localhost tests). */
export function instanceUrl(value) {
  let url;
  try {
    url = new URL(String(value ?? '').trim());
  } catch {
    throw new Error(
      'Indica la dirección de Photos, por ejemplo https://photos.example.com',
    );
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
    throw new Error('La dirección de Photos debe usar https://.');
  if (url.username || url.password)
    throw new Error('La dirección no puede incluir usuario ni contraseña.');
  return url.origin;
}

export function emptyBuilderConfig() {
  return {
    format: builderConfigFormat,
    version: 1,
    repository: defaultRepository,
    instances: [],
  };
}

export function readBuilderConfig(path = builderConfigPath()) {
  if (!existsSync(path)) return emptyBuilderConfig();
  const config = JSON.parse(readFileSync(path, 'utf8'));
  if (config?.format !== builderConfigFormat || config.version !== 1)
    throw new Error(
      `${path} no es una configuración del equipo de compilación.`,
    );
  return {
    ...emptyBuilderConfig(),
    ...config,
    instances: Array.isArray(config.instances) ? config.instances : [],
  };
}

export function writeBuilderConfig(config, path = builderConfigPath()) {
  const directory = dirname(path);
  if (!existsSync(directory)) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    restrictToOwner(directory, { directory: true });
  }
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  if (!restrictToOwner(path))
    console.warn(`Aviso: no se pudieron restringir los permisos de ${path}.`);
}

/**
 * Adds or replaces the entry of a freshly paired instance. Refuses an identity that conflicts with
 * another pinned instance: two instances must never share a package (and therefore a key).
 */
export function addInstance(config, entry) {
  const others = config.instances.filter((item) => item.url !== entry.url);
  const clash = others.find(
    (item) =>
      item.applicationId === entry.applicationId ||
      item.instanceId === entry.instanceId,
  );
  if (clash)
    throw new Error(
      `${clash.url} ya usa la identidad ${clash.applicationId}. Dos instancias no pueden compartir paquete ni clave.`,
    );
  const previous = config.instances.find((item) => item.url === entry.url);
  const warning =
    previous &&
    (previous.instanceId !== entry.instanceId ||
      previous.applicationId !== entry.applicationId)
      ? `Atención: ${entry.url} tenía la identidad ${previous.applicationId} y ahora ${entry.applicationId}.`
      : undefined;
  return { config: { ...config, instances: [...others, entry] }, warning };
}

export function findInstance(config, url) {
  if (!url) {
    if (config.instances.length === 1) return config.instances[0];
    throw new Error(
      config.instances.length
        ? 'Indica la dirección de la instancia.'
        : 'Este equipo no está emparejado con ninguna instancia.',
    );
  }
  const origin = instanceUrl(url);
  const found = config.instances.find((item) => item.url === origin);
  if (!found) throw new Error(`Este equipo no está emparejado con ${origin}.`);
  return found;
}
