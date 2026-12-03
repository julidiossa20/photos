# Photos

Photos es una biblioteca personal de fotografías y vídeos en desarrollo. La base actual incluye registro, sesiones, panel privado y perfil. La interfaz React se comparte entre el navegador y Android. Consulta la [visión del producto](docs/product.md) y el [roadmap por fases](docs/roadmap.md).

El monorepo usa npm Workspaces, Node 24 LTS, TypeScript estricto, Biome, React, Vite, Express, TypeORM, PostgreSQL, Capacitor, Nginx y Docker Compose.

## Empezar con Docker

Requisitos del equipo anfitrión: Git, Docker Engine en ejecución y Docker Compose v2. En Windows, usa Docker Desktop con contenedores Linux. Docker ejecuta Node, npm, PostgreSQL y Nginx.

Desde la raíz, crea una configuración local con secretos aleatorios. El comando usa PowerShell o una shell POSIX. En Linux agrega `--user "$(id -u):$(id -g)"` después de `--rm` para crear el archivo con tu usuario.

```sh
docker run --rm --mount "type=bind,source=${PWD},target=/workspace" node:24-bookworm-slim node /workspace/scripts/configure-local.mjs
docker compose up -d --build --wait
```

- Interfaz en `http://localhost:8080`.
- Swagger en `http://localhost:8080/api/v1/docs/`.
- Liveness en `http://localhost:8080/api/v1/health` y readiness en `http://localhost:8080/api/v1/ready`.
- La API aplica las migraciones al arrancar en el Compose de desarrollo. Los datos se guardan en un volumen.

```sh
docker compose --profile test run --build --rm tools
docker compose --profile test run --rm tools npm run typecheck
docker compose --profile test run --rm tools npm run lint
docker compose --profile test run --rm tools npm run format:check
docker compose --profile test stop db-test
```

Para recompilar después de editar el código, ejecuta de nuevo `docker compose up -d --build --wait`. Consulta los logs con `docker compose logs -f api web`.

El [motor privado de almacenamiento](docs/storage.md#activación-y-comprobación) puede habilitarse con un volumen identificado y persistente.

El APK de depuración y el AAB sin firma también se pueden compilar con Docker. El [flujo Android](docs/mobile.md) incluye el comando y los requisitos de licencia, conexión y firma.

## Desarrollo local con recarga

Instala Node 24 LTS y npm 11. Reutiliza el archivo `.env` anterior o genéralo con `node scripts/configure-local.mjs`.

```sh
npm ci
npm run hooks:install
docker compose -f docker-compose.yml -f docker-compose.local.yml up -d --wait db
npm run db:migrate
npm run dev
```

Abre `http://localhost:5173`. Vite reenvía `/api` a Express vía proxy.

El pre-commit revisa el contenido preparado, TypeScript y las pruebas rápidas. GitHub Actions ejecuta la suite completa con PostgreSQL. [Verificaciones de calidad](docs/development.md#calidad-automática)

| Comandos desde la raíz                                       | Uso                                           |
| ------------------------------------------------------------ | --------------------------------------------- |
| `npm install`, `npm ci`                                      | Instalar o reproducir el lockfile raíz        |
| `npm run dev`, `npm run dev:web`, `npm run dev:api`          | Arrancar aplicaciones para editar con recarga |
| `npm run build`, `npm run build:web`, `npm run build:api`    | Compilar                                      |
| `npm run lint`, `npm run typecheck`                          | Revisar código y tipos                        |
| `npm run format`, `npm run format:check`                     | Aplicar o comprobar formato                   |
| `npm test`, `npm run test:web`, `npm run test:api`           | Ejecutar Vitest                               |
| `npm run test:quick`                                         | Ejecutar pruebas sin PostgreSQL               |
| `npm run db:migrate`, `npm run db:revert`, `npm run db:seed` | Gestionar el esquema y datos de desarrollo    |
| `npm run db:prune-sessions`                                  | Consultar sesiones antiguas candidatas        |
| `npm run android:sync`, `npm run android:open`               | Preparar o abrir Android                      |
| `npm run android:apk`, `npm run android:aab`                 | Compilar APK de depuración o AAB              |
| `npm run docker:up`, `npm run docker:down`                   | Alias de Compose cuando npm está disponible   |

[Arquitectura](docs/architecture.md) · [Desarrollo](docs/development.md) · [Seguridad](docs/security.md) · [PostgreSQL](docs/database.md) · [Android](docs/mobile.md) · [Despliegue](docs/deployment.md) · [Roadmap](docs/roadmap.md) · [Instrucciones para agentes](AGENTS.md)

# Biblioteca con Docker y Vite

En desarrollo, Docker Compose inicializa su volumen multimedia y arranca el procesamiento de miniaturas. Abre Photos en `http://localhost:8080`. Para editar el frontend con recarga en `http://localhost:5173`, configura `DEV_API_TARGET=http://127.0.0.1:8080` en `.env` y ejecuta `npm run dev:web`. Así ambos puertos usan la misma base, biblioteca y herramientas multimedia de Docker.

Consulta [Importar desde Google Fotos](docs/imports.md#desde-biblioteca) para seleccionar una carpeta completa o importar un Takeout dividido en varios ZIP.
