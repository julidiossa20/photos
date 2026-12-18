# Cierre técnico de Photos v1.0.0

Photos v1.0.0 reúne las fases web 00–11. El cierre parte de la revisión independiente de `99fd859` y queda pendiente de la última revisión y de la autorización de publicación.

## Instalación y actualización

El procedimiento crea `photos_app` antes de las migraciones. El propietario aplica las migraciones y después ejecuta el mismo archivo SQL de concesiones en altas y actualizaciones. El SQL permite corregir las concesiones omitidas si el rol se creó después de migrar. Aplica los permisos explícitos del esquema vigente y se ejecuta en una transacción. Las migraciones históricas se conservan. [Procedimiento de instalación](../deployment.md#producción-local-en-el-puerto-8080) · [Concesiones de PostgreSQL](../../infrastructure/postgres/photos-app-grants.sql)

`GET /api/v1/ready` verifica con la conexión de la API las columnas y relaciones del modelo familiar, las vistas de autorización, la biblioteca central y el registro de configuración. También valida el volumen y el esquema de procesamiento cuando hay almacenamiento configurado. [Ruta de disponibilidad](../../apps/api/src/modules/health/routes.ts)

La instalación limpia usó PostgreSQL 18 vacío y las imágenes de producción en un proyecto Compose aislado. Aplicó las 31 migraciones, inicializó el volumen y comprobó disponibilidad, registro del administrador, inicio de sesión, modo Administrador y creación y consulta de una carpeta. La conexión real de la API se identificó como `photos_app`, sin atributos elevados, permiso para crear objetos en `public` ni acceso de lectura a las antiguas tablas de concesiones. [Privilegios en PostgreSQL 18](https://www.postgresql.org/docs/18/sql-grant.html)

La actualización usó otro proyecto Compose. Se reprodujo el orden anterior con el rol creado después de las 31 migraciones, sus concesiones originales y una cuenta y una carpeta sintéticas ya guardadas. Disponibilidad devolvió 503 con esos permisos. Tras comprobar que la migración no tenía cambios pendientes y reaplicar las concesiones vigentes, devolvió 200. La cuenta inició sesión y la carpeta mantuvo su identificador.

## Representación administrativa

El Centro de control presenta nombres de acciones en español y conserva la identificación de quien ejecutó el cambio y de la cuenta representada. Los registros históricos se interpretan al mostrarlos. [Guía de biblioteca familiar](../user-guide/family.md#comprobar-qué-puede-hacer-un-familiar)

Las pruebas con PostgreSQL 18 verifican una aportación pendiente en la cuenta representada y su SHA-256, creación y edición permitida dentro del árbol, visibilidad del álbum y atribución de cada operación. Cuando un cambio de contexto y una escritura vinculada al contexto anterior compiten por el mismo bloqueo, la escritura obsoleta devuelve 409 y el favorito se conserva. Durante la representación, la API rechaza el cambio de contraseña, el listado y el cierre remoto de sesiones. La suite incluye pruebas de aislamiento, descarga, integridad y restauración portable. [Prueba familiar](../../apps/api/tests/family-consolidation.integration.test.ts)

## Comprobaciones finales

- Pasaron `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test -- --maxWorkers=1` y `npm run build` en la imagen de herramientas de Compose. La ejecución de la suite completa pasó 168 pruebas en 25 archivos con PostgreSQL 18, FFmpeg y ExifTool. Se ejecutó con un worker para reducir la contención local. Los casos de concurrencia mantienen sus peticiones paralelas.
- La ejecución previa de la suite focalizada pasó 46 pruebas. Las comprobaciones de edición y atribución añadidas después se incluyen en la suite completa.
- Se construyeron las imágenes de producción de Nginx, API, worker y migraciones, y se verificó la instalación y la actualización con datos sintéticos.
- `npm audit --omit=dev` devolvió cero avisos para el lockfile consultado. La compilación conserva el aviso conocido por el tamaño de MapLibre, que se carga al abrir el mapa.

## Versión y programación posterior

El manifiesto principal, los cuatro workspaces y el lockfile quedan en `1.0.0`. La configuración de CI añade las subidas a `develop` para recibir resultados antes de integrar a `main`. Conserva las subidas a `main` y las solicitudes de cambio. [Flujo de CI](../../.github/workflows/ci.yml) · [Filtros de ramas de GitHub Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)

La fase 12 será gestión documental. Home queda propuesta para la fase 13. Android e inteligencia multimedia local pasan a una etapa posterior. [Changelog](../../CHANGELOG.md) · [Seguimiento](progress.md)

## Archivos de la intervención

- **Instalación y disponibilidad.** `infrastructure/postgres/photos-app-grants.sql`, `apps/api/src/modules/health/routes.ts` y `docs/deployment.md`.
- **Historial y validación.** `apps/web/src/components/pages/FamilyAccounts.tsx`, `apps/web/src/routes/AppRoutes.test.tsx`, `apps/api/tests/family-consolidation.integration.test.ts`, `apps/api/tests/storage.test.ts` y `docs/user-guide/family.md`.
- **Versión y CI.** `package.json`, `package-lock.json`, los manifiestos de `apps/api`, `apps/web`, `packages/api-client` y `packages/shared`, `.github/workflows/ci.yml`, `CHANGELOG.md`, `README.md` y `docs/versioning.md`.
- **Evolución.** Índice, plan maestro, seguimiento, consolidación, auditoría previa, registro de pendientes y fichas de fases 10, 11, Android e inteligencia multimedia local en `docs/evolution`.

Quedan pendientes las mediciones de rendimiento con bibliotecas físicas representativas, las pruebas de accesibilidad con tecnologías de asistencia, los ensayos de recuperación física y la validación del despliegue definitivo con TLS y el proxy del servidor de referencia. Los resultados de Compose corresponden al entorno local aislado. [Registro único](pending-fixes.md#pendientes-para-después-de-la-consolidación-web)
