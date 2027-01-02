import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { HttpError } from '../../common/errors.js';
import { readConfig } from '../../config/env.js';
import { makeDataSource } from '../../database/data-source.js';
import { androidIdentityStore } from './builder/index.js';
import {
  androidReleases,
  androidReleasesDirectory,
  releasePolicy,
} from './releases.js';
import { declaredFieldsSchema, readReleaseManifest } from './validation.js';

const usage =
  'Usa publish|verify --apk <archivo> [--manifest <photos-x.y.z.release.json>] [--version-name <nombre>] [--version-code <n>] [--min-supported <n>] [--min-sdk <n>] [--notes-file <archivo>] [--git-revision <sha>] [--signer-sha256 <huella>] [--sha256 <huella>], o cleanup.';

let db: ReturnType<typeof makeDataSource> | undefined;
try {
  const [command, ...rest] = process.argv.slice(2);
  if (command !== 'publish' && command !== 'verify' && command !== 'cleanup')
    throw new Error(usage);
  const config = readConfig();
  const directory = androidReleasesDirectory(config);
  if (!directory) throw new Error('Configura ANDROID_RELEASES_DIR.');
  // Same identity (applicationId, locked signer) as the HTTP routes.
  db = await makeDataSource(config).initialize();
  const releases = androidReleases(
    directory,
    releasePolicy(
      config,
      androidIdentityStore(db, config, process.env, () => releases.current()),
    ),
  );
  if (command === 'cleanup') {
    console.log(JSON.stringify(await releases.cleanup()));
  } else {
    const { values } = parseArgs({
      args: rest,
      strict: true,
      options: {
        apk: { type: 'string' },
        manifest: { type: 'string' },
        'version-name': { type: 'string' },
        'version-code': { type: 'string' },
        'min-supported': { type: 'string' },
        'min-sdk': { type: 'string' },
        'notes-file': { type: 'string' },
        'git-revision': { type: 'string' },
        'signer-sha256': { type: 'string' },
        sha256: { type: 'string' },
      },
    });
    if (!values.apk) throw new Error(usage);
    const input: Record<string, unknown> = {};
    if (values.manifest) {
      const manifest = readReleaseManifest(
        (await readFile(values.manifest, 'utf8')).replace(/^\uFEFF/, ''),
      );
      if (!manifest) throw new Error('El manifiesto no es un JSON válido.');
      Object.assign(input, manifest);
    }
    const overrides = {
      versionName: values['version-name'],
      versionCode: values['version-code'],
      minSupportedVersionCode: values['min-supported'],
      minAndroidSdk: values['min-sdk'],
      gitRevision: values['git-revision'],
      signerSha256: values['signer-sha256'],
      sha256: values.sha256,
    };
    for (const [name, value] of Object.entries(overrides))
      if (value !== undefined) input[name] = value;
    if (values['notes-file'])
      input.releaseNotes = (await readFile(values['notes-file'], 'utf8'))
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*[-*]\s+/, '').trim())
        .filter(Boolean);
    const declared = declaredFieldsSchema.parse(input);
    if (command === 'verify') {
      const verification = await releases.verify(values.apk, declared);
      console.log(JSON.stringify(verification, null, 2));
      if (!verification.ok) process.exitCode = 1;
    } else {
      const manifest = await releases.publish(
        values.apk,
        declared,
        false,
        'cli',
      );
      console.log(JSON.stringify(manifest, null, 2));
    }
  }
} catch (error) {
  console.error(
    error instanceof Error
      ? error.message
      : 'No se pudo completar la operación de Android.',
  );
  if (error instanceof HttpError)
    for (const issue of error.issues ?? []) console.error(`- ${issue.message}`);
  process.exitCode = 1;
} finally {
  await db?.destroy();
}
