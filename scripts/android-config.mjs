// Server domain and private CA for Android builds, stored next to the signing data outside the repo
// (~/.photos-android, or ANDROID_SIGNING_DIR). An existing .android/config.json in the repo takes precedence.
//   npm run android:config                                   show the current configuration
//   npm run android:config -- set --origin https://photos.example.lan --ca private-server-domains.crt
//   npm run android:config -- set --env-file /ruta/.env.prod --ca ca.crt [--server-cert server.crt]
//   npm run android:config -- set --trusted-domains otro.example.lan   (extra hosts for the CA)
//   npm run android:config -- set --remove-ca
//   npm run android:config -- check [--server-cert server.crt]
//   npm run android:config -- export --output photos-android-config.json
//   npm run android:config -- import --input photos-android-config.json
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  configFormat,
  inspectCaPem,
  networkSecurityConfigXml,
  originFromDeployEnv,
  parseApiOrigin,
  parseTrustedDomains,
  readDomainConfig,
  readEnvFile,
  restrictToOwner,
  runMain,
  signingDir,
  verifyServerCertificate,
} from './android-env.mjs';

const caFileName = 'trusted-ca.pem';

/** Validates a configuration object ({apiOrigin, trustedDomains, caPem}) and returns it normalized. */
export function validateConfig({
  apiOrigin,
  trustedDomains = [],
  caPem,
  serverPem,
  now = new Date(),
}) {
  const origin = parseApiOrigin(apiOrigin);
  const host = new URL(origin).hostname;
  const domains = parseTrustedDomains(
    Array.isArray(trustedDomains) ? trustedDomains.join(',') : trustedDomains,
  ).filter((domain) => domain !== host);
  const ca = caPem ? inspectCaPem(caPem, { now }) : undefined;
  if (ca)
    networkSecurityConfigXml({
      domains: [host, ...domains],
      withPrivateCa: true,
    });
  let server;
  if (serverPem) {
    if (!ca)
      throw new Error(
        'Para comprobar el certificado del servidor indica también la CA.',
      );
    server = verifyServerCertificate({ serverPem, caPem: ca.pem, host, now });
  }
  return { apiOrigin: origin, trustedDomains: domains, ca, server };
}

export function exportBundle({ apiOrigin, trustedDomains, ca }) {
  return {
    format: configFormat,
    version: 1,
    apiOrigin,
    trustedDomains,
    ...(ca && { caPem: ca.pem }),
  };
}

export function parseBundle(bundle) {
  if (bundle?.format !== configFormat || bundle.version !== 1)
    throw new Error(
      'El archivo no es una configuración exportada de Photos Android.',
    );
  return bundle;
}

/** Writes config.json and trusted-ca.pem where the current config lives, or in the signing folder. */
function save(config, dir) {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
    restrictToOwner(dir, { directory: true });
  }
  const caPath = join(dir, caFileName);
  if (config.ca) writeFileSync(caPath, config.ca.pem);
  else rmSync(caPath, { force: true });
  writeFileSync(
    join(dir, 'config.json'),
    `${JSON.stringify(
      {
        format: configFormat,
        version: 1,
        apiOrigin: config.apiOrigin,
        trustedDomains: config.trustedDomains,
        caFile: config.ca ? caFileName : null,
      },
      null,
      2,
    )}\n`,
  );
}

function report(config) {
  const lines = [
    `Servidor: ${config.apiOrigin}`,
    `Dominios con CA privada: ${config.ca ? [new URL(config.apiOrigin).hostname, ...config.trustedDomains].join(', ') : '(ninguno: solo CA del sistema)'}`,
  ];
  for (const cert of config.ca?.certificates ?? [])
    lines.push(
      `CA: ${cert.subject}`,
      `  SHA-256 ${cert.sha256}`,
      `  caduca ${cert.validTo.slice(0, 10)}`,
    );
  if (config.server)
    lines.push(
      `Certificado del servidor válido para el dominio y firmado por «${config.server.issuer}» (caduca ${config.server.validTo.slice(0, 10)}).`,
    );
  for (const warning of config.ca?.warnings ?? [])
    lines.push(`Aviso: ${warning}`);
  console.log(lines.join('\n'));
}

const readText = (path) =>
  path ? readFileSync(resolve(path), 'utf8') : undefined;

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      origin: { type: 'string' },
      'env-file': { type: 'string' },
      ca: { type: 'string' },
      'remove-ca': { type: 'boolean', default: false },
      'trusted-domains': { type: 'string' },
      'server-cert': { type: 'string' },
      input: { type: 'string' },
      output: { type: 'string' },
    },
    strict: true,
  });
  const [command = 'show'] = positionals;
  const current = readDomainConfig();
  const dir = current?.dir ?? signingDir();

  if (command === 'show' || command === 'check') {
    if (!current) {
      console.log(
        'Sin configuración. Usa: npm run android:config -- set --origin https://… --ca ca.crt',
      );
      return;
    }
    report(
      validateConfig({
        ...current,
        serverPem: readText(values['server-cert']),
      }),
    );
  } else if (command === 'set') {
    if (values.origin && values['env-file'])
      throw new Error('Usa --origin o --env-file, no ambos.');
    const apiOrigin = values['env-file']
      ? originFromDeployEnv(readEnvFile(resolve(values['env-file'])))
      : (values.origin ?? current?.apiOrigin);
    if (values.ca && values['remove-ca'])
      throw new Error('Usa --ca o --remove-ca, no ambos.');
    const config = validateConfig({
      apiOrigin,
      trustedDomains:
        values['trusted-domains'] ?? current?.trustedDomains ?? [],
      caPem: values['remove-ca']
        ? undefined
        : (readText(values.ca) ?? current?.caPem),
      serverPem: readText(values['server-cert']),
    });
    save(config, dir);
    report(config);
    console.log(`Guardado en ${dir}.`);
  } else if (command === 'export') {
    if (!current) throw new Error('No hay configuración que exportar.');
    const json = `${JSON.stringify(exportBundle(validateConfig(current)), null, 2)}\n`;
    if (values.output) {
      if (existsSync(values.output))
        throw new Error(`${values.output} ya existe.`);
      writeFileSync(values.output, json);
      console.log(`Exportado a ${values.output} (solo datos públicos).`);
    } else process.stdout.write(json);
  } else if (command === 'import') {
    if (!values.input) throw new Error('Indica el archivo con --input.');
    const bundle = parseBundle(JSON.parse(readFileSync(values.input, 'utf8')));
    const config = validateConfig({
      ...bundle,
      serverPem: readText(values['server-cert']),
    });
    save(config, dir);
    report(config);
    console.log(`Importado en ${dir}.`);
  } else
    throw new Error(
      'Uso: npm run android:config -- [show|set|check|export|import] [opciones]',
    );
}

runMain(import.meta.url, main);
