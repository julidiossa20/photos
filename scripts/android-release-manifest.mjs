import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const downloadUrl = '/api/v1/android/release/apk';

const versionNamePattern = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,39}$/;
const gitRevisionPattern = /^[0-9a-fA-F]{7,64}$/;
const maxVersionCode = 2_100_000_000;
const maxNotes = 50;
const maxNoteLength = 500;

function integer(value, name, min, max) {
  const number = Number(value);
  if (!/^\d+$/.test(String(value).trim()) || number < min || number > max)
    throw new Error(`${name} debe ser un entero entre ${min} y ${max}.`);
  return number;
}

export async function sha256File(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export function parseNotes(text) {
  const notes = String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-*]\s+/, '').trim())
    .filter(Boolean);
  if (notes.length > maxNotes)
    throw new Error(`Se admiten hasta ${maxNotes} notas de versión.`);
  for (const note of notes)
    if (note.length > maxNoteLength)
      throw new Error(`Cada nota admite hasta ${maxNoteLength} caracteres.`);
  return notes;
}

/** Accepts a bare digest, a colon-separated digest or apksigner --print-certs output. */
export function parseSignerSha256(text) {
  const source = String(text ?? '');
  const line =
    source.match(/certificate SHA-256 digest:\s*([0-9a-fA-F:]+)/)?.[1] ??
    source.trim();
  const digest = line.replaceAll(':', '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(digest))
    throw new Error('La huella SHA-256 del firmante no es válida.');
  return digest;
}

export async function buildManifest({
  apk,
  versionName,
  versionCode,
  minSupported = '1',
  notes = '',
  gitRevision,
  signerSha256,
  minSdk = '24',
  now = new Date(),
}) {
  if (!apk) throw new Error('Indica el APK con --apk.');
  const name = String(versionName ?? '').trim();
  if (!versionNamePattern.test(name))
    throw new Error('versionName no es válido.');
  const code = integer(versionCode, 'versionCode', 1, maxVersionCode);
  const minimum = integer(minSupported, 'minSupportedVersionCode', 1, code);
  const sdk = integer(minSdk, 'minAndroidSdk', 21, 100);
  const info = await stat(apk);
  if (!info.isFile() || info.size === 0)
    throw new Error('El APK no existe o está vacío.');
  const manifest = {
    versionName: name,
    versionCode: code,
    minSupportedVersionCode: minimum,
    publishedAt: now.toISOString(),
    sizeBytes: info.size,
    sha256: await sha256File(apk),
    downloadUrl,
    releaseNotes: parseNotes(notes),
    minAndroidSdk: sdk,
  };
  if (gitRevision) {
    if (!gitRevisionPattern.test(gitRevision))
      throw new Error('La revisión de Git no es válida.');
    manifest.gitRevision = gitRevision.toLowerCase();
  }
  if (signerSha256) manifest.signerSha256 = parseSignerSha256(signerSha256);
  return manifest;
}

const applicationIdPattern =
  /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;

/** Publication fields (photos-<version>.release.json): androidReleaseFieldsSchema plus applicationId. */
export async function buildReleaseFields({ applicationId, ...options }) {
  if (!applicationIdPattern.test(String(applicationId ?? '')))
    throw new Error('applicationId no es válido.');
  const manifest = await buildManifest(options);
  return {
    applicationId,
    versionName: manifest.versionName,
    versionCode: manifest.versionCode,
    minSupportedVersionCode: manifest.minSupportedVersionCode,
    minAndroidSdk: manifest.minAndroidSdk,
    releaseNotes: manifest.releaseNotes,
    ...(manifest.gitRevision && { gitRevision: manifest.gitRevision }),
    ...(manifest.signerSha256 && { signerSha256: manifest.signerSha256 }),
    sha256: manifest.sha256,
    sizeBytes: manifest.sizeBytes,
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      apk: { type: 'string' },
      'version-name': { type: 'string' },
      'version-code': { type: 'string' },
      'min-supported': { type: 'string', default: '1' },
      notes: { type: 'string' },
      'notes-file': { type: 'string' },
      'git-revision': { type: 'string' },
      'signer-sha256': { type: 'string' },
      'min-sdk': { type: 'string', default: '24' },
      'application-id': { type: 'string' },
      output: { type: 'string' },
    },
    strict: true,
  });
  if (values.notes !== undefined && values['notes-file'])
    throw new Error('Usa --notes o --notes-file, no ambos.');
  const notes = values['notes-file']
    ? await readFile(values['notes-file'], 'utf8')
    : values.notes;
  const build = values['application-id']
    ? (options) =>
        buildReleaseFields({
          ...options,
          applicationId: values['application-id'],
        })
    : buildManifest;
  const manifest = await build({
    apk: values.apk,
    versionName: values['version-name'],
    versionCode: values['version-code'],
    minSupported: values['min-supported'],
    notes,
    gitRevision: values['git-revision'],
    signerSha256: values['signer-sha256'],
    minSdk: values['min-sdk'],
  });
  const json = `${JSON.stringify(manifest, null, 2)}\n`;
  if (values.output) await writeFile(values.output, json);
  else process.stdout.write(json);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
