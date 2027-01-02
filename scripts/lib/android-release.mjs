// Local signed Android release, importable by the CLI (scripts/android-release.mjs) and the
// local builder assistant (scripts/android-builder.mjs). One APK per Photos deployment: the
// buildConfig fixes its identity (applicationId, name), server origin, private CA and version.
// Builds inside Docker (Dockerfile.android, target release-artifacts) with the keystore of that
// applicationId, its passwords and the CA as BuildKit secrets, then verifies the APK and writes
// the publication files.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import {
  checkApplicationId,
  checkAppName,
  clean,
  defaultAppName,
  gitRevision,
  gitTags,
  inspectCaPem,
  loadAndroidEnv,
  networkSecurityConfigXml,
  parseApiOrigin,
  parseTrustedDomains,
  readPackageVersion,
  resolveVersion,
  root,
} from '../android-env.mjs';
import {
  buildReleaseFields,
  parseNotes,
  parseSignerSha256,
} from '../android-release-manifest.mjs';
import { readKeystore } from './android-keystores.mjs';

/** Stages reported through onProgress, in order (the builder adds deployment, source, upload and publish). */
export const releaseStages = Object.freeze([
  'web',
  'capacitor',
  'gradle',
  'sign',
]);

/** Error with the stage that failed and the last (sanitized) log lines. */
export class AndroidReleaseError extends Error {
  constructor(stage, message, { cause, logTail } = {}) {
    super(message, { cause });
    this.name = 'AndroidReleaseError';
    this.stage = stage;
    this.logTail = logTail ?? '';
  }
}

const redactions = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----.*/g, '[clave privada omitida]'],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 ***'],
  [/(\/\/)[^/\s:@]+:[^/\s@]+@/g, '$1***@'],
  [
    /\b([\w.-]*(?:password|passwd|pwd|passphrase|token|secret|authorization|api[_-]?key)[\w.-]*)(\s*[=:]\s*)("[^"]*"|'[^']*'|\S+)/gi,
    '$1$2***',
  ],
];

/** Removes the given secret values and anything that looks like a credential from a log line. */
export function sanitizeLogLine(line, secrets = []) {
  let text = String(line ?? '').replace(/\r$/, '');
  if (/PRIVATE KEY/.test(text)) return '[línea omitida: clave privada]';
  for (const secret of secrets)
    if (secret && String(secret).length >= 4)
      text = text.replaceAll(String(secret), '***');
  for (const [pattern, replacement] of redactions)
    text = text.replace(pattern, replacement);
  return text.length > 4000 ? `${text.slice(0, 4000)}…` : text;
}

/** Last lines of the build output (already sanitized), bounded in size. */
export class LogTail {
  constructor(maxBytes = 64 * 1024) {
    this.maxBytes = maxBytes;
    this.lines = [];
    this.bytes = 0;
  }

  push(line) {
    this.lines.push(line);
    this.bytes += Buffer.byteLength(line) + 1;
    while (this.bytes > this.maxBytes && this.lines.length > 1)
      this.bytes -= Buffer.byteLength(this.lines.shift()) + 1;
  }

  text() {
    return this.lines.join('\n');
  }
}

export function releaseNotesPath(sourceDir = root) {
  return join(sourceDir, 'apps', 'web', 'android', 'release-notes.md');
}

/** Returns the "## X.Y.Z" section of release-notes.md (headings may add a date), or [] if absent. */
export function extractReleaseNotes(markdown, versionName) {
  const lines = String(markdown ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/\r?\n/);
  const heading = new RegExp(
    `^##\\s+\\[?v?${versionName.replaceAll('.', '\\.')}\\]?(\\s|$)`,
  );
  const start = lines.findIndex((line) => heading.test(line));
  if (start < 0) return [];
  const section = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,2}\s/.test(line)) break;
    section.push(line);
  }
  return parseNotes(section.join('\n'));
}

function readReleaseNotes(sourceDir, versionName) {
  const path = releaseNotesPath(sourceDir);
  return existsSync(path)
    ? extractReleaseNotes(readFileSync(path, 'utf8'), versionName)
    : [];
}

export function parseBadging(text) {
  const source = String(text ?? '');
  const packageLine =
    source.split(/\r?\n/).find((line) => line.startsWith('package:')) ?? '';
  const field = (name) =>
    packageLine.match(new RegExp(`\\b${name}='([^']*)'`))?.[1];
  const minSdk = source.match(/^(?:min)?[sS]dkVersion:'(\d+)'$/m)?.[1];
  return {
    applicationId: field('name'),
    versionCode: field('versionCode'),
    versionName: field('versionName'),
    label: source.match(/^application-label:'(.*)'$/m)?.[1],
    minSdk,
    debuggable: /^application-debuggable/m.test(source),
  };
}

/** Checks apksigner --print-certs and aapt2 badging output against the expected release. */
export function checkReleaseApk({ apksignerText, badgingText, expected }) {
  const signer = String(apksignerText ?? '');
  if (!/^Verified using v[23](\.\d+)? scheme .*: true$/m.test(signer))
    throw new Error('El APK no está firmado con el esquema v2 o v3.');
  const signers = new Set(
    [...signer.matchAll(/^Signer #(\d+) certificate SHA-256 digest:/gm)].map(
      (m) => m[1],
    ),
  );
  if (signers.size !== 1)
    throw new Error('El APK debe tener exactamente un firmante.');
  const signerSha256 = parseSignerSha256(signer);
  if (
    expected.signerSha256 &&
    parseSignerSha256(expected.signerSha256) !== signerSha256
  )
    throw new Error(
      'El APK está firmado con otra clave distinta de la de su applicationId.',
    );
  const badging = parseBadging(badgingText);
  if (badging.applicationId !== expected.applicationId)
    throw new Error(
      `El applicationId del APK (${badging.applicationId}) no es ${expected.applicationId}.`,
    );
  if (
    badging.versionName !== expected.versionName ||
    badging.versionCode !== String(expected.versionCode)
  )
    throw new Error(
      `La versión del APK (${badging.versionName} ${badging.versionCode}) no es ${expected.versionName} (${expected.versionCode}).`,
    );
  if (expected.displayName && badging.label !== expected.displayName)
    throw new Error(
      `El nombre del APK («${badging.label ?? ''}») no es «${expected.displayName}».`,
    );
  if (badging.debuggable)
    throw new Error('El APK de publicación es depurable.');
  if (!badging.minSdk)
    throw new Error('No se pudo leer minSdkVersion del APK.');
  return { signerSha256, minSdk: badging.minSdk };
}

export function releaseFileNames(versionName, versionCode) {
  const base = `photos-${versionName}-${versionCode}`;
  return {
    apk: `${base}.apk`,
    manifest: `${base}.release.json`,
    checksum: `${base}.apk.sha256`,
    notes: 'release-notes.md',
  };
}

/** Expected release values from the environment (CI `package` command). */
export function expectedFromEnv(env) {
  return {
    applicationId: env.ANDROID_APP_ID,
    displayName: env.ANDROID_APP_NAME,
    versionName: env.ANDROID_VERSION_NAME,
    versionCode: env.ANDROID_VERSION_CODE,
    signerSha256: clean(env.ANDROID_KEYSTORE_SIGNER_SHA256),
    minSupportedVersionCode: clean(env.ANDROID_MIN_SUPPORTED_VERSION_CODE),
    gitRevision: clean(env.ANDROID_GIT_REVISION),
  };
}

/**
 * Verifies the built APK and writes the publication files; never overwrites an existing release.
 * expected: { applicationId, versionName, versionCode, displayName?, signerSha256?,
 *             minSupportedVersionCode?, gitRevision? }
 */
export async function packageRelease({
  apk,
  apksignerText,
  badgingText,
  expected,
  notes = [],
  outDir,
}) {
  const { signerSha256, minSdk } = checkReleaseApk({
    apksignerText,
    badgingText,
    expected,
  });
  const names = releaseFileNames(expected.versionName, expected.versionCode);
  const paths = Object.fromEntries(
    Object.entries(names).map(([key, name]) => [key, join(outDir, name)]),
  );
  if (Object.values(paths).some((path) => existsSync(path)))
    throw new Error(
      `Ya existe una publicación en ${outDir}. No se sobrescribe.`,
    );
  mkdirSync(outDir, { recursive: true });
  copyFileSync(apk, paths.apk);
  const fields = await buildReleaseFields({
    apk: paths.apk,
    applicationId: expected.applicationId,
    versionName: expected.versionName,
    versionCode: String(expected.versionCode),
    minSupported: String(expected.minSupportedVersionCode ?? '1'),
    notes: notes.join('\n'),
    gitRevision: expected.gitRevision,
    signerSha256,
    minSdk,
  });
  const title = expected.displayName ?? defaultAppName;
  writeFileSync(paths.manifest, `${JSON.stringify(fields, null, 2)}\n`);
  writeFileSync(paths.checksum, `${fields.sha256}  ${names.apk}\n`);
  writeFileSync(
    paths.notes,
    `# ${title} ${fields.versionName} (${fields.versionCode})\n\n${notes.map((note) => `- ${note}`).join('\n')}\n`,
  );
  return { fields, paths };
}

function git(args, cwd) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  });
  return result.error || result.status !== 0 ? undefined : result.stdout;
}

/**
 * Validates a buildConfig against `sourceDir` and returns it normalized:
 * { applicationId, displayName, origin, caPem?, trustedDomains, versionName, versionCode,
 *   revision?, minSupportedVersionCode, releaseNotes }.
 * versionName must be the apps/web/package.json version of sourceDir (X.Y.Z); versionCode may be
 * any value in 1..2100000000 (the server assigns it); revision must be the HEAD of sourceDir.
 */
export function normalizeBuildConfig(buildConfig, { sourceDir = root } = {}) {
  const config = buildConfig ?? {};
  const applicationId = checkApplicationId(config.applicationId);
  const displayName = checkAppName(config.displayName ?? defaultAppName);
  const origin = parseApiOrigin(config.origin);
  const host = new URL(origin).hostname;
  const trustedDomains = parseTrustedDomains(
    Array.isArray(config.trustedDomains)
      ? config.trustedDomains.join(',')
      : config.trustedDomains,
  );
  let caPem;
  if (clean(config.caPem)) {
    caPem = inspectCaPem(config.caPem).pem;
    // Throws for an IP origin: a private CA is limited by domain name.
    networkSecurityConfigXml({
      domains: [...new Set([host, ...trustedDomains])],
      withPrivateCa: true,
    });
  }
  const packageVersion = readPackageVersion(sourceDir);
  const { versionName, versionCode } = resolveVersion({
    packageVersion,
    env: {
      ANDROID_VERSION_NAME: config.versionName,
      ANDROID_VERSION_CODE:
        config.versionCode === undefined || config.versionCode === null
          ? undefined
          : String(config.versionCode),
    },
    release: true,
    tags: gitTags({}, sourceDir),
  });
  const head = git(['rev-parse', 'HEAD'], sourceDir)?.trim().toLowerCase();
  const revision = clean(config.revision)?.toLowerCase() ?? head;
  if (revision && !/^[0-9a-f]{7,64}$/.test(revision))
    throw new Error('La revisión debe ser un hash hexadecimal.');
  if (revision && head && !head.startsWith(revision))
    throw new Error(
      `La revisión ${revision.slice(0, 12)} no es la del código (${head.slice(0, 12)}).`,
    );
  const minSupportedVersionCode = Number(config.minSupportedVersionCode ?? 1);
  if (
    !Number.isInteger(minSupportedVersionCode) ||
    minSupportedVersionCode < 1 ||
    minSupportedVersionCode > versionCode
  )
    throw new Error(`minSupportedVersionCode debe estar en 1..${versionCode}.`);
  const releaseNotes = config.releaseNotes
    ? parseNotes(
        Array.isArray(config.releaseNotes)
          ? config.releaseNotes.join('\n')
          : config.releaseNotes,
      )
    : readReleaseNotes(sourceDir, versionName);
  return {
    applicationId,
    displayName,
    origin,
    caPem,
    trustedDomains,
    versionName,
    versionCode,
    revision,
    minSupportedVersionCode,
    releaseNotes,
  };
}

/**
 * buildConfig from the local environment, for manual use (`npm run android:release`):
 * ANDROID_APP_ID, ANDROID_APP_NAME, ANDROID_API_ORIGIN (or .android/config.json), the CA of the
 * domain config or ANDROID_TRUSTED_CA_FILE, ANDROID_TRUSTED_DOMAINS, ANDROID_VERSION_CODE,
 * ANDROID_MIN_SUPPORTED_VERSION_CODE and the revision of sourceDir.
 */
export function buildConfigFromEnv({
  sourceDir = root,
  env = process.env,
} = {}) {
  const merged = loadAndroidEnv({ env });
  if (!merged.ANDROID_API_ORIGIN)
    throw new Error(
      'Falta el origen del servidor: npm run android:config o ANDROID_API_ORIGIN.',
    );
  const codeOverride = clean(merged.ANDROID_VERSION_CODE);
  return {
    applicationId: merged.ANDROID_APP_ID,
    displayName: merged.ANDROID_APP_NAME,
    origin: merged.ANDROID_API_ORIGIN,
    caPem: merged.ANDROID_TRUSTED_CA_FILE
      ? readFileSync(merged.ANDROID_TRUSTED_CA_FILE, 'utf8')
      : null,
    trustedDomains: parseTrustedDomains(merged.ANDROID_TRUSTED_DOMAINS),
    versionName: readPackageVersion(sourceDir),
    versionCode: codeOverride ? Number(codeOverride) : undefined,
    minSupportedVersionCode: clean(merged.ANDROID_MIN_SUPPORTED_VERSION_CODE),
    revision: gitRevision(merged, sourceDir),
  };
}

/** docker buildx arguments: only public values; secrets travel as files or environment references. */
export function dockerReleaseArgs({
  config,
  keystore,
  staging,
  caFile,
  hasKeyPassword,
  sourceDir = root,
}) {
  const buildArgs = {
    ANDROID_ACCEPT_SDK_LICENSES: 'yes',
    ANDROID_APP_ID: config.applicationId,
    ANDROID_APP_NAME: config.displayName,
    ANDROID_API_ORIGIN: config.origin,
    ANDROID_TRUSTED_DOMAINS: config.trustedDomains.join(','),
    ANDROID_VERSION_NAME: config.versionName,
    ANDROID_VERSION_CODE: String(config.versionCode),
    ANDROID_GIT_REVISION: config.revision ?? '',
    ANDROID_KEY_ALIAS: keystore.keyAlias,
    ANDROID_KEYSTORE_TYPE: keystore.keystoreFile.toLowerCase().endsWith('.jks')
      ? 'jks'
      : 'pkcs12',
  };
  const args = [
    'buildx',
    'build',
    '--progress',
    'plain',
    '--platform',
    'linux/amd64',
    '--file',
    join(sourceDir, 'apps', 'web', 'Dockerfile.android'),
    '--target',
    'release-artifacts',
    // BuildKit caches by command, not by secret content: always re-run the signing stage.
    '--no-cache-filter',
    'release',
    ...Object.entries(buildArgs).flatMap(([name, value]) => [
      '--build-arg',
      `${name}=${value}`,
    ]),
    '--secret',
    `id=android_keystore,src=${keystore.keystoreFile}`,
    '--secret',
    'id=android_keystore_password,env=PHOTOS_ANDROID_KEYSTORE_PASSWORD',
  ];
  if (hasKeyPassword)
    args.push(
      '--secret',
      'id=android_key_password,env=PHOTOS_ANDROID_KEY_PASSWORD',
    );
  if (caFile) args.push('--secret', `id=android_trusted_ca,src=${caFile}`);
  args.push('--output', `type=local,dest=${staging}`, sourceDir);
  return args;
}

/**
 * Maps a line of `docker buildx --progress plain` output to a stage, only moving forward.
 * Dockerfile.android marks its steps with "photos-stage=<stage>" (visible in the step header
 * even when BuildKit reuses the cache); Gradle signs while packaging (:app:packageRelease).
 */
export function releaseStageFromLine(line, current = releaseStages[0]) {
  const marker = /photos-stage=([a-z]+)/.exec(line)?.[1];
  const next = /> Task :app:packageRelease\b/.test(line) ? 'sign' : marker;
  if (!releaseStages.includes(next)) return current;
  return releaseStages.indexOf(next) > releaseStages.indexOf(current)
    ? next
    : current;
}

function runDocker(args, { env, signal, onLine }) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn('docker', args, {
      env,
      signal,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    for (const stream of [child.stdout, child.stderr])
      createInterface({ input: stream }).on('line', onLine);
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0
        ? resolvePromise()
        : reject(new Error(`docker buildx terminó con el código ${code}.`)),
    );
  });
}

const stageMessages = {
  web: 'Compilando la web',
  capacitor: 'Preparando el proyecto Android',
  gradle: 'Compilando el APK con Gradle',
  sign: 'Firmando y verificando el APK',
};

/**
 * Builds, signs, verifies and packages one instance of `sourceDir` (a clean checkout) into `outDir`.
 *   buildConfig: { applicationId, displayName, origin, caPem?, versionCode?, versionName?, revision?,
 *                  trustedDomains?, minSupportedVersionCode?, releaseNotes? } (see normalizeBuildConfig).
 *   The key is the one of applicationId in <signing dir>/keystores (never created here).
 *   onProgress({ stage, percent: null, message }) — stage in releaseStages (nothing is measurable).
 *   onLog(line) — sanitized Docker/BuildKit output.
 * Resolves { outDir, paths: { apk, manifest, checksum, notes }, fields, signerSha256 }.
 * Rejects with AndroidReleaseError { stage, logTail } (or an AbortError when `signal` aborts).
 */
export async function buildSignedRelease({
  sourceDir = root,
  outDir,
  signal,
  onProgress = () => {},
  onLog = () => {},
  env: processEnv = process.env,
  acceptSdkLicenses = clean(processEnv.ANDROID_ACCEPT_SDK_LICENSES) === 'yes',
  allowDirty = false,
  buildConfig,
} = {}) {
  const source = resolve(sourceDir);
  const tail = new LogTail();
  let secrets = [];
  let stage = releaseStages[0];
  const report = (next, message = stageMessages[next]) => {
    stage = next;
    onProgress({ stage, percent: null, message });
  };
  const fail = (error) => {
    if (error?.name === 'AbortError') throw error;
    if (error instanceof AndroidReleaseError) {
      error.logTail ||= tail.text();
      throw error;
    }
    throw new AndroidReleaseError(
      stage,
      sanitizeLogLine(
        error instanceof Error ? error.message : String(error),
        secrets,
      ),
      { cause: error, logTail: tail.text() },
    );
  };

  let config;
  let keystore;
  let target;
  try {
    report('web', 'Comprobando la configuración');
    config = normalizeBuildConfig(
      buildConfig ?? buildConfigFromEnv({ sourceDir: source, env: processEnv }),
      { sourceDir: source },
    );
    if (!acceptSdkLicenses)
      throw new Error(
        'Revisa la licencia del Android SDK (https://developer.android.com/studio#terms-and-conditions) y acéptala con --accept-sdk-licenses o ANDROID_ACCEPT_SDK_LICENSES=yes.',
      );
    const status = git(['status', '--porcelain'], source);
    if (status === undefined && !allowDirty)
      throw new Error(`${source} no es un repositorio Git legible.`);
    if (status?.trim() && !allowDirty)
      throw new Error(
        'Hay cambios sin confirmar: la publicación no correspondería a la revisión. Usa --allow-dirty solo para pruebas.',
      );
    keystore = readKeystore(config.applicationId, {
      env: loadAndroidEnv({ env: processEnv }),
    });
    if (!keystore.ready)
      throw new AndroidReleaseError(
        'sign',
        `No hay clave de firma para ${config.applicationId}${keystore.exists ? ' (falta su contraseña)' : ''}. Créala una vez con: npm run android:signing -- init --app-id ${config.applicationId}`,
      );
    secrets = [keystore.keystorePassword, keystore.keyPassword];
    target = resolve(
      outDir ??
        join(
          root,
          'android-artifacts',
          'release',
          config.applicationId,
          String(config.versionCode),
        ),
    );
    if (
      Object.values(
        releaseFileNames(config.versionName, config.versionCode),
      ).some((name) => existsSync(join(target, name)))
    )
      throw new Error(
        `Ya existe una publicación en ${target}. No se sobrescribe.`,
      );
    const docker = spawnSync('docker', ['buildx', 'version'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    if (docker.error || docker.status !== 0)
      throw new Error('Necesitas Docker con buildx en este equipo.');
    signal?.throwIfAborted();
  } catch (error) {
    fail(error);
  }

  const suffix = randomBytes(6).toString('hex');
  const staging = join(dirname(target), `.staging-${suffix}`);
  const inputs = join(dirname(target), `.inputs-${suffix}`);
  const output = join(dirname(target), `.output-${suffix}`);
  mkdirSync(staging, { recursive: true });
  try {
    let caFile;
    if (config.caPem) {
      mkdirSync(inputs, { recursive: true });
      caFile = join(inputs, 'trusted-ca.pem');
      writeFileSync(caFile, config.caPem);
    }
    report(
      'web',
      `Compilando ${config.displayName} ${config.versionName} (${config.versionCode}) en Docker`,
    );
    const hasKeyPassword = keystore.keyPassword !== keystore.keystorePassword;
    await runDocker(
      dockerReleaseArgs({
        config,
        keystore,
        staging,
        caFile,
        hasKeyPassword,
        sourceDir: source,
      }),
      {
        signal,
        env: {
          ...processEnv,
          PHOTOS_ANDROID_KEYSTORE_PASSWORD: keystore.keystorePassword,
          ...(hasKeyPassword && {
            PHOTOS_ANDROID_KEY_PASSWORD: keystore.keyPassword,
          }),
        },
        onLine: (raw) => {
          const line = sanitizeLogLine(raw, secrets);
          tail.push(line);
          onLog(line);
          const next = releaseStageFromLine(line, stage);
          if (next !== stage) report(next);
        },
      },
    );
    signal?.throwIfAborted();
    if (stage !== 'sign') report('sign');
    const { fields } = await packageRelease({
      apk: join(staging, 'app-release.apk'),
      apksignerText: readFileSync(join(staging, 'apksigner.txt'), 'utf8'),
      badgingText: readFileSync(join(staging, 'badging.txt'), 'utf8'),
      expected: {
        applicationId: config.applicationId,
        displayName: config.displayName,
        versionName: config.versionName,
        versionCode: config.versionCode,
        signerSha256: keystore.signerSha256,
        minSupportedVersionCode: config.minSupportedVersionCode,
        gitRevision: config.revision,
      },
      notes: config.releaseNotes,
      outDir: output,
    });
    // Files appear in outDir only once everything passed.
    mkdirSync(target, { recursive: true });
    const paths = {};
    for (const [key, name] of Object.entries(
      releaseFileNames(config.versionName, config.versionCode),
    )) {
      renameSync(join(output, name), join(target, name));
      paths[key] = join(target, name);
    }
    onProgress({ stage: 'sign', percent: null, message: 'Publicación lista' });
    return { outDir: target, paths, fields, signerSha256: fields.signerSha256 };
  } catch (error) {
    return fail(error);
  } finally {
    for (const dir of [staging, inputs, output])
      rmSync(dir, { recursive: true, force: true });
  }
}
