// Shared Android build environment: defaults, local config, version, git revision,
// origin/CA validation and the generated network security config.
import { spawnSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const defaultAppId = 'dev.julidiossa.photos';
export const defaultAppName = 'Photos';
export const defaultKeyAlias = 'photos';
/** Single keystore of earlier versions, before one key per applicationId. */
export const keystoreFileName = 'photos-release.p12';
export const configFormat = 'photos-android-config';
export const maxVersionCode = 2_100_000_000;
const caResource = 'private_ca';
const caExpiryWarningDays = 90;
const dayMs = 86_400_000;

/** Empty or blank values count as unset, so an empty variable never disables a default. */
export function clean(value) {
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim();
  return text ? text : undefined;
}

export function readEnvFile(path) {
  if (!existsSync(path)) return {};
  return parseEnv(readFileSync(path, 'utf8'));
}

export function isInside(parent, child) {
  const path = relative(resolve(parent), resolve(child));
  return path === '' || (!path.startsWith('..') && !isAbsolute(path));
}

export function androidConfigDir(base = root) {
  return join(base, '.android');
}

export function signingDir(env = process.env) {
  return resolve(
    clean(env.ANDROID_SIGNING_DIR) ?? join(homedir(), '.photos-android'),
  );
}

/** Restricts a secret file or folder to the current user (chmod on POSIX, icacls on Windows). */
export function restrictToOwner(path, { directory = false } = {}) {
  if (process.platform !== 'win32') {
    chmodSync(path, directory ? 0o700 : 0o600);
    return true;
  }
  const user = clean(process.env.USERNAME);
  if (!user) return false;
  const account = clean(process.env.USERDOMAIN)
    ? `${process.env.USERDOMAIN}\\${user}`
    : user;
  const result = spawnSync(
    'icacls',
    [
      path,
      '/inheritance:r',
      '/grant:r',
      `${account}:${directory ? '(OI)(CI)F' : 'F'}`,
    ],
    { stdio: 'ignore', windowsHide: true },
  );
  return !result.error && result.status === 0;
}

// ---------------------------------------------------------------- identity

const applicationIdPattern = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const appNamePattern = /^[\p{L}\p{N} ._()-]{1,50}$/u;

/** Lowercase Java package name, also safe as a file name. */
export function checkApplicationId(value) {
  const id = clean(value);
  if (!id || id.length > 100 || !applicationIdPattern.test(id))
    throw new Error(
      `«${id ?? ''}» no es un applicationId válido (minúsculas, p. ej. dev.julidiossa.photos).`,
    );
  return id;
}

/** Name shown under the icon: letters, digits, spaces and . _ ( ) - (safe inside Android resources). */
export function checkAppName(value) {
  const name = clean(value);
  if (!name || !appNamePattern.test(name) || /^[.\s]/.test(name))
    throw new Error(
      `«${name ?? ''}» no es un nombre válido para la aplicación (hasta 50 letras, números, espacios y . _ ( ) -).`,
    );
  return name;
}

// ---------------------------------------------------------------- version

const versionPattern =
  /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})(?:-([0-9A-Za-z][0-9A-Za-z.-]{0,30}))?$/;

export function parseVersion(name) {
  const text = String(name ?? '').trim();
  const match = versionPattern.exec(text);
  if (!match)
    throw new Error(
      `La versión «${text}» no tiene el formato X.Y.Z (Y y Z hasta 999). Corrige "version" en apps/web/package.json.`,
    );
  const [major, minor, patch] = match.slice(1, 4).map(Number);
  return { name: text, major, minor, patch, prerelease: match[4] };
}

export function versionCodeFor(version) {
  const { major, minor, patch } =
    typeof version === 'string' ? parseVersion(version) : version;
  const code = major * 1_000_000 + minor * 1_000 + patch;
  if (code < 1 || code > maxVersionCode)
    throw new Error(
      `El versionCode ${code} está fuera de 1..${maxVersionCode}.`,
    );
  return code;
}

/** Tags pointing at the built commit: any android-v* tag must match the package version. */
export function checkReleaseTags(tags, versionName) {
  const androidTags = tags.filter((tag) => tag.startsWith('android-v'));
  if (androidTags.length && !androidTags.includes(`android-v${versionName}`))
    throw new Error(
      `La etiqueta ${androidTags.join(', ')} no coincide con la versión ${versionName} de apps/web/package.json.`,
    );
}

/**
 * versionName comes from apps/web/package.json; versionCode = X·1000000 + Y·1000 + Z.
 * A release keeps the package versionName (no prerelease) but accepts any versionCode override,
 * because the server assigns it so that each instance only moves forward.
 */
export function resolveVersion({
  packageVersion,
  env = {},
  release = false,
  tags = [],
}) {
  const override = clean(env.ANDROID_VERSION_NAME);
  const codeOverride = clean(env.ANDROID_VERSION_CODE);
  if (release && override && override !== packageVersion)
    throw new Error(
      `ANDROID_VERSION_NAME (${override}) difiere de apps/web/package.json (${packageVersion}). Cambia la versión en package.json.`,
    );
  const version = parseVersion(
    release ? packageVersion : (override ?? packageVersion),
  );
  if (release && version.prerelease)
    throw new Error(
      `La versión ${version.name} es preliminar: una publicación usa X.Y.Z sin sufijo.`,
    );
  let versionCode = versionCodeFor(version);
  if (codeOverride) {
    if (
      !/^[1-9]\d{0,9}$/.test(codeOverride) ||
      Number(codeOverride) > maxVersionCode
    )
      throw new Error('ANDROID_VERSION_CODE debe ser un entero positivo.');

    versionCode = Number(codeOverride);
  }
  if (release) checkReleaseTags(tags, version.name);
  return { versionName: version.name, versionCode };
}

export function readPackageVersion(base = root) {
  return JSON.parse(
    readFileSync(join(base, 'apps', 'web', 'package.json'), 'utf8'),
  ).version;
}

function git(args, cwd) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  });
  return !result.error && result.status === 0
    ? result.stdout.trim()
    : undefined;
}

export function gitRevision(env = process.env, cwd = root) {
  const revision =
    clean(env.ANDROID_GIT_REVISION) ??
    git(['rev-parse', 'HEAD'], cwd) ??
    clean(env.GITHUB_SHA);
  if (revision && !/^[0-9a-fA-F]{7,64}$/.test(revision))
    throw new Error('ANDROID_GIT_REVISION debe ser un hash hexadecimal.');
  return revision?.toLowerCase();
}

export function gitTags(env = process.env, cwd = root) {
  const tags = (git(['tag', '--points-at', 'HEAD'], cwd) ?? '')
    .split(/\s+/)
    .filter(Boolean);
  if (env.GITHUB_REF_TYPE === 'tag' && clean(env.GITHUB_REF_NAME))
    tags.push(env.GITHUB_REF_NAME.trim());
  return [...new Set(tags)];
}

// ---------------------------------------------------------------- origin and CA

const labelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function isDomainName(value) {
  const name = String(value ?? '').toLowerCase();
  if (!name || name.length > 253 || /^\d+(\.\d+){3}$/.test(name)) return false;
  return name.split('.').every((label) => labelPattern.test(label));
}

/** Returns the normalized https origin (no path, query, credentials or IP). */
export function parseApiOrigin(value) {
  const text = clean(value);
  if (!text)
    throw new Error(
      'Indica el origen del servidor, por ejemplo https://photos.example.org.',
    );
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`«${text}» no es una dirección válida.`);
  }
  if (url.protocol !== 'https:')
    throw new Error('El origen del servidor debe usar https://.');
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/'
  )
    throw new Error(
      'Indica solo el origen (https://dominio[:puerto]), sin ruta, consulta ni credenciales.',
    );
  if (!isDomainName(url.hostname) && !/^\d+(\.\d+){3}$/.test(url.hostname))
    throw new Error(
      'El origen del servidor necesita un nombre de dominio o una IPv4.',
    );
  return url.origin;
}

export function parseTrustedDomains(value) {
  const domains = String(value ?? '')
    .split(/[\s,]+/)
    .map((domain) => domain.trim().toLowerCase())
    .filter(Boolean);
  for (const domain of domains)
    if (!isDomainName(domain))
      throw new Error(
        `ANDROID_TRUSTED_DOMAINS contiene un dominio no válido: ${domain}.`,
      );
  return [...new Set(domains)];
}

/** Picks the first https origin of WEB_ORIGINS from a Photos deployment env file. */
export function originFromDeployEnv(values) {
  const origins = String(values.WEB_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const https = origins.filter((origin) => origin.startsWith('https://'));
  if (!https.length)
    throw new Error('El archivo no define un origen https:// en WEB_ORIGINS.');
  return parseApiOrigin(https[0]);
}

const pemBlock =
  /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;

export function splitPem(text) {
  return String(text ?? '').match(pemBlock) ?? [];
}

function fingerprint(cert) {
  return cert.fingerprint256.replaceAll(':', '').toLowerCase();
}

/**
 * Validates the public private-CA PEM (one or more certificates, e.g. old and new CA during a renewal):
 * no private key, nothing but certificates, CA:TRUE and currently valid.
 */
export function inspectCaPem(text, { now = new Date() } = {}) {
  const pem = String(text ?? '');
  if (/PRIVATE KEY/.test(pem))
    throw new Error(
      'El PEM contiene una clave privada. Usa solo el certificado público de la CA.',
    );
  const blocks = splitPem(pem);
  if (!blocks.length)
    throw new Error('El archivo no contiene ningún certificado PEM.');
  if (pem.replace(pemBlock, '').trim())
    throw new Error('El archivo contiene datos además de certificados PEM.');
  const warnings = [];
  const certificates = blocks.map((block) => {
    let cert;
    try {
      cert = new X509Certificate(block);
    } catch {
      throw new Error('Un certificado del archivo no se puede leer.');
    }
    if (!cert.ca)
      throw new Error(
        `«${cert.subject.replaceAll('\n', ', ')}» no es una CA (CA:TRUE). Usa el certificado de la autoridad, no el del servidor.`,
      );
    if (cert.validFromDate > now)
      throw new Error('La CA todavía no es válida.');
    if (cert.validToDate <= now) throw new Error('La CA ha caducado.');
    const days = Math.floor((cert.validToDate - now) / dayMs);
    if (days < caExpiryWarningDays)
      warnings.push(`La CA caduca en ${days} días: prepara la renovación.`);
    return {
      subject: cert.subject.replaceAll('\n', ', '),
      sha256: fingerprint(cert),
      validTo: cert.validToDate.toISOString(),
    };
  });
  return { pem: `${blocks.join('\n')}\n`, certificates, warnings };
}

/** Optional offline check: the server certificate (leaf first, then intermediates) chains to the CA and matches host. */
export function verifyServerCertificate({
  serverPem,
  caPem,
  host,
  now = new Date(),
}) {
  if (/PRIVATE KEY/.test(String(serverPem)))
    throw new Error(
      'El certificado del servidor incluye una clave privada: usa solo el certificado.',
    );
  const chain = splitPem(serverPem).map((block) => new X509Certificate(block));
  if (!chain.length)
    throw new Error('No hay certificado del servidor en el archivo.');
  const anchors = splitPem(caPem).map((block) => new X509Certificate(block));
  const [leaf] = chain;
  if (!leaf.checkHost(host))
    throw new Error(`El certificado del servidor no es válido para ${host}.`);
  let current = leaf;
  for (let depth = 0; depth <= chain.length; depth++) {
    if (current.validFromDate > now || current.validToDate <= now)
      throw new Error(
        `«${current.subject.replaceAll('\n', ', ')}» está caducado o aún no es válido.`,
      );
    const anchor = anchors.find(
      (ca) => current.checkIssued(ca) && current.verify(ca.publicKey),
    );
    if (anchor)
      return {
        subject: leaf.subject.replaceAll('\n', ', '),
        issuer: anchor.subject.replaceAll('\n', ', '),
        validTo: leaf.validToDate.toISOString(),
      };
    const next = chain.find(
      (cert) =>
        cert !== current &&
        cert.ca &&
        current.checkIssued(cert) &&
        current.verify(cert.publicKey),
    );
    if (!next) break;
    current = next;
  }
  throw new Error('El certificado del servidor no procede de la CA indicada.');
}

/** System CAs everywhere; the private CA only for the listed domains; cleartext forbidden. */
export function networkSecurityConfigXml({
  domains = [],
  withPrivateCa = false,
} = {}) {
  for (const domain of domains)
    if (!isDomainName(domain))
      throw new Error(
        `La CA privada se limita por nombre de dominio, no por IP: ${domain}.`,
      );
  if (withPrivateCa && !domains.length)
    throw new Error(
      'La CA privada necesita ANDROID_API_ORIGIN para limitarla a ese dominio.',
    );
  const lines = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<network-security-config>',
    '    <base-config cleartextTrafficPermitted="false">',
    '        <trust-anchors>',
    '            <certificates src="system" />',
    '        </trust-anchors>',
    '    </base-config>',
  ];
  if (withPrivateCa)
    lines.push(
      '    <domain-config cleartextTrafficPermitted="false">',
      ...domains.map(
        (domain) =>
          `        <domain includeSubdomains="false">${domain}</domain>`,
      ),
      '        <trust-anchors>',
      '            <certificates src="system" />',
      `            <certificates src="@raw/${caResource}" />`,
      '        </trust-anchors>',
      '    </domain-config>',
    );
  lines.push('</network-security-config>', '');
  return lines.join('\n');
}

// ---------------------------------------------------------------- local config

/** Domain/CA config locations: the repository .android/ (override), then the signing folder outside the repo. */
export function domainConfigDirs({ base = root, env = process.env } = {}) {
  return [androidConfigDir(base), signingDir(env)];
}

/**
 * Reads the domain/CA config written by `npm run android:config`, or undefined.
 * Returns { dir, path, apiOrigin, trustedDomains, caFile?, caPem? } (public data only).
 */
export function readDomainConfig({ base = root, env = process.env } = {}) {
  for (const dir of domainConfigDirs({ base, env })) {
    const path = join(dir, 'config.json');
    if (!existsSync(path)) continue;
    const config = JSON.parse(readFileSync(path, 'utf8'));
    if (config.format !== configFormat)
      throw new Error(`${path} no es una configuración de Photos Android.`);
    const caFile = config.caFile ? resolve(dir, config.caFile) : undefined;
    const hasCa = Boolean(caFile && existsSync(caFile));
    return {
      dir,
      path,
      apiOrigin: config.apiOrigin,
      trustedDomains: config.trustedDomains ?? [],
      caFile: hasCa ? caFile : undefined,
      caPem: hasCa ? readFileSync(caFile, 'utf8') : undefined,
    };
  }
  return undefined;
}
/**
 * Merges, in priority order: process env (non-empty), .env.android.local (advanced overrides),
 * .android/config.json (origin and CA), then defaults. Signing keys are read only by release
 * builds, from <signing dir>/keystores (see lib/android-keystores.mjs).
 */
export function loadAndroidEnv({ base = root, env = process.env } = {}) {
  const result = {};
  const layer = (source) => {
    // VITE_ANDROID_API_ORIGIN is the legacy name of ANDROID_API_ORIGIN within the same layer.
    const values = {
      ...source,
      ANDROID_API_ORIGIN:
        clean(source.ANDROID_API_ORIGIN) ?? source.VITE_ANDROID_API_ORIGIN,
    };
    delete values.VITE_ANDROID_API_ORIGIN;
    for (const [name, value] of Object.entries(values))
      if (result[name] === undefined && clean(value) !== undefined)
        result[name] = clean(value);
  };
  layer(env);
  layer(readEnvFile(join(base, '.env.android.local')));
  const config = readDomainConfig({ base, env: result });
  if (config)
    layer({
      ANDROID_API_ORIGIN: config.apiOrigin,
      ANDROID_TRUSTED_DOMAINS: config.trustedDomains.join(','),
      ANDROID_TRUSTED_CA_FILE: config.caFile,
    });
  result.ANDROID_APP_ID = checkApplicationId(
    result.ANDROID_APP_ID ?? defaultAppId,
  );
  result.ANDROID_APP_NAME = checkAppName(
    result.ANDROID_APP_NAME ?? defaultAppName,
  );
  result.ANDROID_KEY_ALIAS ??= defaultKeyAlias;
  if (result.ANDROID_KEYSTORE_PASSWORD)
    result.ANDROID_KEY_PASSWORD ??= result.ANDROID_KEYSTORE_PASSWORD;
  if (result.ANDROID_API_ORIGIN) {
    result.ANDROID_API_ORIGIN = parseApiOrigin(result.ANDROID_API_ORIGIN);
    result.VITE_ANDROID_API_ORIGIN = result.ANDROID_API_ORIGIN;
  }
  for (const name of ['ANDROID_KEYSTORE_FILE', 'ANDROID_TRUSTED_CA_FILE'])
    if (result[name]) result[name] = resolve(base, result[name]);
  return result;
}

/**
 * loadAndroidEnv plus version and git revision, ready for Gradle. Local config comes from `base`
 * (the checkout running the scripts); version and revision from `sourceDir` (the code being built).
 */
export function loadBuildEnv({
  base = root,
  sourceDir = base,
  env = process.env,
  release = false,
} = {}) {
  const result = loadAndroidEnv({ base, env });
  const version = resolveVersion({
    packageVersion: readPackageVersion(sourceDir),
    env: result,
    release,
    tags: release ? gitTags(result, sourceDir) : [],
  });
  result.ANDROID_VERSION_NAME = version.versionName;
  result.ANDROID_VERSION_CODE = String(version.versionCode);
  const revision = gitRevision(result, sourceDir);
  if (revision) result.ANDROID_GIT_REVISION = revision;
  return result;
}

export function securityResDir(base = root) {
  return join(
    base,
    'apps',
    'web',
    'android',
    'app',
    'generated',
    'security',
    'res',
  );
}

/** Writes res/xml/network_security_config.xml (and res/raw/private_ca.pem when a CA is configured). */
export function prepareSecurityResources(env, base = root) {
  const dir = securityResDir(base);
  rmSync(dir, { recursive: true, force: true });
  const host = env.ANDROID_API_ORIGIN
    ? new URL(env.ANDROID_API_ORIGIN).hostname
    : undefined;
  const domains = [
    ...new Set(
      [host, ...parseTrustedDomains(env.ANDROID_TRUSTED_DOMAINS)].filter(
        Boolean,
      ),
    ),
  ];
  let ca;
  if (env.ANDROID_TRUSTED_CA_FILE) {
    if (!existsSync(env.ANDROID_TRUSTED_CA_FILE))
      throw new Error(
        `ANDROID_TRUSTED_CA_FILE no existe: ${env.ANDROID_TRUSTED_CA_FILE}`,
      );
    ca = inspectCaPem(readFileSync(env.ANDROID_TRUSTED_CA_FILE, 'utf8'));
    mkdirSync(join(dir, 'raw'), { recursive: true });
    writeFileSync(join(dir, 'raw', `${caResource}.pem`), ca.pem);
  }
  mkdirSync(join(dir, 'xml'), { recursive: true });
  writeFileSync(
    join(dir, 'xml', 'network_security_config.xml'),
    networkSecurityConfigXml({
      domains: ca ? domains : [],
      withPrivateCa: Boolean(ca),
    }),
  );
  return { domains: ca ? domains : [], ca };
}

/** Non-secret summary for logs. */
export function describeEnv(env) {
  return [
    `applicationId: ${env.ANDROID_APP_ID} («${env.ANDROID_APP_NAME}»)`,
    env.ANDROID_VERSION_NAME &&
      `versión: ${env.ANDROID_VERSION_NAME} (${env.ANDROID_VERSION_CODE})`,
    env.ANDROID_GIT_REVISION &&
      `revisión: ${env.ANDROID_GIT_REVISION.slice(0, 12)}`,
    `servidor: ${env.ANDROID_API_ORIGIN ?? '(sin origen propuesto)'}`,
    `CA privada: ${env.ANDROID_TRUSTED_CA_FILE ? 'sí' : 'no'}`,
    `firma: ${env.ANDROID_KEYSTORE_FILE && env.ANDROID_KEYSTORE_PASSWORD ? `almacén ${env.ANDROID_KEYSTORE_FILE}, alias ${env.ANDROID_KEY_ALIAS}` : 'sin configurar'}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function writeGithubEnv(values, file = process.env.GITHUB_ENV) {
  if (!file) return;
  const lines = Object.entries(values).map(([name, value]) => {
    if (/[\r\n]/.test(String(value)))
      throw new Error(`${name} no puede tener saltos de línea.`);
    return `${name}=${value}`;
  });
  writeFileSync(file, `${lines.join('\n')}\n`, { flag: 'a' });
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { release: { type: 'boolean', default: false } },
    strict: true,
  });
  const [command = 'show'] = positionals;
  if (command === 'prepare') {
    const env = loadAndroidEnv();
    const { domains } = prepareSecurityResources(env);
    console.log(
      domains.length
        ? `network_security_config: CA privada para ${domains.join(', ')}.`
        : 'network_security_config: solo CA del sistema.',
    );
  } else if (command === 'version') {
    const env = loadBuildEnv({ release: values.release });
    console.log(`${env.ANDROID_VERSION_NAME} (${env.ANDROID_VERSION_CODE})`);
    writeGithubEnv({
      ANDROID_VERSION_NAME: env.ANDROID_VERSION_NAME,
      ANDROID_VERSION_CODE: env.ANDROID_VERSION_CODE,
    });
  } else if (command === 'show') {
    console.log(describeEnv(loadBuildEnv({ release: values.release })));
  } else
    throw new Error(
      'Uso: node scripts/android-env.mjs [show|version|prepare] [--release]',
    );
}

export function runMain(url, fn) {
  if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(url))
    fn().catch((error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}

runMain(import.meta.url, main);
