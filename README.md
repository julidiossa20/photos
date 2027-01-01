# Photos

Photos es una biblioteca personal de fotos y vídeos que puedes alojar en tu equipo.

El monorepo incorpora Authentication para el acceso común, Documents para el archivo documental y Home para la organización doméstica. Entra por `/auth/` en el mismo origen para elegir entre las aplicaciones autorizadas. El desarrollo de Documents y Home queda pendiente de validación integral. [Arquitectura](docs/architecture.md) · [Guía de usuario](docs/user-guide/README.md)

El [cierre técnico de Photos v1.0.0](docs/evolution/release-1.0.0.md) reúne la preparación de la primera versión web estable y las comprobaciones previas a su publicación.

## Qué abrir en el portátil

| Entorno             | Dirección                     | Uso                                      |
| ------------------- | ----------------------------- | ---------------------------------------- |
| Desarrollo          | `http://localhost:5173/auth/` | Programar y ver los cambios al guardar   |
| Preproducción local | `http://localhost:8082`       | Probar en Docker la aplicación compilada |
| Producción local    | `http://localhost:8080`       | Probar la configuración de producción    |

Cada entorno tiene su propio PostgreSQL y sus propias fotos. Si abres varios a la vez, usa perfiles distintos del navegador para mantener separadas las sesiones de `localhost`.

### 1. Desarrollo con recarga

Instala Git, Node 24, npm 11 y Docker Desktop con contenedores Linux. Abre Docker Desktop. Desde la raíz del proyecto, instala las dependencias una vez y arranca Photos.

```sh
npm ci
npm run dev
```

Entra en `http://localhost:5173/auth/` y elige una aplicación. Las cuatro interfaces comparten origen y sesión. Vite actualiza componentes y estilos al guardar. TypeScript recompila los paquetes compartidos y Docker Watch actualiza la API, el worker y el renderizador cuando cambian sus fuentes. El comando prepara `.env` si falta y aplica las migraciones al arrancar. [Guía de desarrollo](docs/development.md)

Si el comando indica que un puerto está ocupado, cierra el otro proceso de desarrollo y vuelve a arrancar. Si editas `.env`, detén el comando con **Ctrl+C** y ejecútalo de nuevo.

Pulsa **Ctrl+C** para salir de Vite y de la vigilancia. Para apagar también los contenedores de desarrollo sin perder los datos:

```sh
docker compose -f docker-compose.yml -f docker-compose.local.yml stop
```

### 2. Preproducción local

Desde la raíz, ejecuta este comando para arrancar y cada vez que quieras probar cambios nuevos. Si todavía falta `.env`, créalo una vez con `node scripts/configure-local.mjs`.

```sh
docker compose -f docker-compose.yml -f docker-compose.preprod.yml up -d --build --wait
```

Entra en `http://localhost:8082`. Para apagar ese entorno, sustituye `up -d --build --wait` por `stop`.

### 3. Producción local

Usa `docker-compose.prod.yml` y un archivo de entorno dedicado. La [guía de producción](docs/deployment.md#producción-local-en-el-puerto-8080) incluye la preparación inicial y el comando de actualización.

## Servidor

Photos funciona en cualquier anfitrión Linux con Docker Compose: en [Private Server](docs/deployment.md#en-private-server), en otro servidor o en un mini-PC, con el mismo `docker-compose.prod.yml`. No depende de un servidor, dominio, certificado o red concretos. Consulta [cómo instalar y actualizar Photos](docs/deployment.md). Los entornos del portátil sirven para desarrollo y pruebas locales.

## Guías

Si vas a usar Photos para guardar y organizar recuerdos, empieza por la [guía de usuario](docs/user-guide/README.md).

- [Crear el administrador y gestionar cuentas familiares](docs/security.md#administrador-inicial)
- [Importar una carpeta desde Google Fotos](docs/imports.md#desde-biblioteca)
- [Desarrollo y pruebas](docs/development.md)
- [Arquitectura](docs/architecture.md) y [PostgreSQL](docs/database.md)
- [Compilar Android](docs/mobile.md)
