import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { readConfig } from '../../config/env.js';
import { androidReleases, androidReleasesDirectory } from './releases.js';

try {
  const [command, ...rest] = process.argv.slice(2);
  if (command !== 'publish')
    throw new Error(
      'Usa publish --apk <archivo> --version-name <nombre> --version-code <n> --min-supported <n> [--min-sdk <n>] [--notes-file <archivo>] [--git-revision <sha>] [--signer-sha256 <huella>] [--sha256 <huella>].',
    );
  const { values } = parseArgs({
    args: rest,
    strict: true,
    options: {
      apk: { type: 'string' },
      'version-name': { type: 'string' },
      'version-code': { type: 'string' },
      'min-supported': { type: 'string' },
      'min-sdk': { type: 'string', default: '24' },
      'notes-file': { type: 'string' },
      'git-revision': { type: 'string' },
      'signer-sha256': { type: 'string' },
      sha256: { type: 'string' },
    },
  });
  if (
    !values.apk ||
    !values['version-name'] ||
    !values['version-code'] ||
    !values['min-supported']
  )
    throw new Error(
      'Indica --apk, --version-name, --version-code y --min-supported.',
    );
  const directory = androidReleasesDirectory(readConfig());
  if (!directory)
    throw new Error('Configura ANDROID_RELEASES_DIR o MEDIA_ROOT.');
  const releaseNotes = values['notes-file']
    ? (await readFile(values['notes-file'], 'utf8'))
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*[-*]\s+/, '').trim())
        .filter(Boolean)
    : [];
  const manifest = await androidReleases(directory).publish(values.apk, {
    versionName: values['version-name'],
    versionCode: values['version-code'],
    minSupportedVersionCode: values['min-supported'],
    minAndroidSdk: values['min-sdk'],
    releaseNotes,
    gitRevision: values['git-revision'],
    signerSha256: values['signer-sha256'],
    sha256: values.sha256,
  });
  console.log(JSON.stringify(manifest, null, 2));
} catch (error) {
  console.error(
    error instanceof Error
      ? error.message
      : 'No se pudo publicar la versión de Android.',
  );
  process.exitCode = 1;
}
