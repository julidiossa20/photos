// Private signed release CLI over scripts/lib/android-release.mjs.
//   npm run android:release [-- --accept-sdk-licenses] [--app-id id] [--name "Fotos casa"]
//       [--origin https://dominio] [--ca ca.pem] [--version-code n] [--out dir] [--notes-file f] [--allow-dirty]
//   Without flags it uses ANDROID_* variables, .env.android.local and `npm run android:config`.
//   node scripts/android-release.mjs package --apk f --apksigner-output f --badging-output f --out dir   (CI)
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { describeEnv, loadBuildEnv, runMain } from './android-env.mjs';
import { parseNotes } from './android-release-manifest.mjs';
import {
  buildConfigFromEnv,
  buildSignedRelease,
  expectedFromEnv,
  extractReleaseNotes,
  packageRelease,
  releaseNotesPath,
} from './lib/android-release.mjs';

const readNotes = (file) =>
  file ? parseNotes(readFileSync(file, 'utf8')) : undefined;

async function build(values) {
  const env = {
    ...process.env,
    ...Object.fromEntries(
      [
        ['ANDROID_APP_ID', values['app-id']],
        ['ANDROID_APP_NAME', values.name],
        ['ANDROID_API_ORIGIN', values.origin],
        ['ANDROID_TRUSTED_CA_FILE', values.ca && resolve(values.ca)],
        ['ANDROID_VERSION_CODE', values['version-code']],
      ].filter(([, value]) => value),
    ),
  };
  const buildConfig = buildConfigFromEnv({ env });
  const notes = readNotes(values['notes-file']);
  if (notes) buildConfig.releaseNotes = notes;
  const { outDir, paths, fields } = await buildSignedRelease({
    outDir: values.out && resolve(values.out),
    acceptSdkLicenses: values['accept-sdk-licenses'] || undefined,
    allowDirty: values['allow-dirty'],
    buildConfig,
    env,
    onLog: (line) => console.log(line),
    onProgress: ({ stage, message }) =>
      console.log(`[${stage}] ${message ?? ''}`.trimEnd()),
  });
  console.log(
    [
      '',
      `Publicación lista en ${outDir}:`,
      ...Object.values(paths).map((path) => `  ${basename(path)}`),
      `applicationId: ${fields.applicationId}`,
      `SHA-256 del APK: ${fields.sha256}`,
      `Firmante: ${fields.signerSha256}`,
      'Publícala en Photos desde Configuración → Aplicación con el APK y el archivo .release.json.',
    ].join('\n'),
  );
}

async function packageCommand(values) {
  for (const name of ['apk', 'apksigner-output', 'badging-output', 'out'])
    if (!values[name]) throw new Error(`Falta --${name}.`);
  const env = loadBuildEnv({ release: true });
  console.log(describeEnv(env));
  const { fields, paths } = await packageRelease({
    apk: values.apk,
    apksignerText: readFileSync(values['apksigner-output'], 'utf8'),
    badgingText: readFileSync(values['badging-output'], 'utf8'),
    expected: expectedFromEnv(env),
    notes:
      readNotes(values['notes-file']) ??
      extractReleaseNotes(
        readFileSync(releaseNotesPath(), 'utf8'),
        env.ANDROID_VERSION_NAME,
      ),
    outDir: resolve(values.out),
  });
  console.log(
    `${basename(paths.apk)} ${fields.sha256} firmante ${fields.signerSha256}`,
  );
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      'accept-sdk-licenses': { type: 'boolean', default: false },
      'allow-dirty': { type: 'boolean', default: false },
      'app-id': { type: 'string' },
      name: { type: 'string' },
      origin: { type: 'string' },
      ca: { type: 'string' },
      'version-code': { type: 'string' },
      'notes-file': { type: 'string' },
      out: { type: 'string' },
      apk: { type: 'string' },
      'apksigner-output': { type: 'string' },
      'badging-output': { type: 'string' },
    },
    strict: true,
  });
  const [command = 'build'] = positionals;
  if (command === 'build') await build(values);
  else if (command === 'package') await packageCommand(values);
  else
    throw new Error(
      'Uso: node scripts/android-release.mjs [build|package] [opciones]',
    );
}

runMain(import.meta.url, main);
