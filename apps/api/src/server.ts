import { createApp } from './app.js';
import { readConfig } from './config/env.js';
import { makeDataSource } from './database/data-source.js';
import {
  bootstrapAdmin,
  readAdminPassword,
} from './modules/auth/bootstrap-admin.js';

const config = readConfig();
const db = await makeDataSource(config).initialize();
const { app, logger } = createApp(config, db);
const {
  PHOTOS_ADMIN_EMAIL: adminEmail,
  PHOTOS_ADMIN_PASSWORD_FILE: adminFile,
  PHOTOS_ADMIN_PASSWORD: adminPassword,
} = config;
if (adminEmail && (adminFile || adminPassword)) {
  try {
    if (
      await bootstrapAdmin(db, adminEmail, async () =>
        adminFile ? readAdminPassword(adminFile) : (adminPassword ?? ''),
      )
    )
      logger.info('Cuenta de administración inicial configurada.');
  } catch {
    await db.destroy();
    throw new Error(
      'No se pudo configurar la cuenta inicial. Revisa la configuración y las migraciones.',
    );
  }
}
const server = app.listen(config.PORT, config.HOST, () => {
  logger.info({ port: config.PORT }, 'API en ejecución');
});
server.requestTimeout = config.MEDIA_VOLUME_ID ? 300_000 : 30_000;
server.headersTimeout = 15_000;
server.on('error', async (error) => {
  logger.fatal(
    { errorType: error.name, code: (error as NodeJS.ErrnoException).code },
    'Error del servidor HTTP',
  );
  await db.destroy();
  process.exitCode = 1;
});

let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  const timer = setTimeout(() => {
    server.closeAllConnections();
    process.exit(1);
  }, 15_000);
  timer.unref();
  server.close(async () => {
    try {
      await db.destroy();
    } finally {
      clearTimeout(timer);
    }
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
