# Despliegue de Photos

Photos es una aplicación Docker Compose autónoma. `docker-compose.prod.yml` declara todo lo que necesita: servicios, imágenes, redes internas, volúmenes, variables, comprobaciones de salud, límites y la tarea `migrate`. No depende de un servidor, un dominio, un certificado, una red doméstica, una VPN ni una ruta física concreta del anfitrión. Los contenedores usan rutas internas estables (`/var/lib/photos/media`, `/var/lib/photos/document-jobs`, `/var/lib/postgresql`) y quien ejecuta Compose decide dónde se guardan los volúmenes. [ADR 035](adr/035-despliegue-portable.md)

El [README](../README.md#qué-abrir-en-el-portátil) reúne los entornos de desarrollo. Esta guía cubre producción en cualquier anfitrión compatible.

Nginx sirve Authentication en `/auth/`, Documents en `/documents/`, Home en `/home/` y Photos en sus rutas habituales. Al actualizar desde v1.0.0, prepara una copia coordinada, conserva el rol `photos_app`, aplica las migraciones y vuelve a ejecutar las concesiones publicadas. El perfil `processing` arranca el worker y `document-renderer`. Este último usa un volumen temporal propio y arranca sin red. Sin el perfil, las cargas se guardan y la preparación de vistas y texto queda pendiente. [Procesamiento y límites de Documents](evolution/phase-12-documents.md)

Tras actualizar una instalación, entra en Authentication como administrador para conceder Documents o Home a los familiares que deban usarlos. Usa el Centro de control para las concesiones de carpetas. El acceso a Photos conserva el alcance de la instalación anterior.

## Qué necesita cualquier anfitrión

- Linux con Docker Engine y Docker Compose v2 reciente, o Docker Desktop para ensayos.
- Un proxy TLS en el mismo anfitrión que publique tu dominio en HTTPS y reenvíe a `127.0.0.1:WEB_PORT` (8080 por omisión). Photos no gestiona certificados ni DNS.
- Un archivo de entorno fuera del repositorio creado a partir de [`.env.prod.example`](../.env.prod.example).
- Espacio persistente para los volúmenes:

| Volumen            | Contenido                                  | Tipo                                                     |
| ------------------ | ------------------------------------------ | -------------------------------------------------------- |
| `db`               | PostgreSQL 18                              | Persistente. Inclúyelo en los respaldos                  |
| `media`            | Originales, derivados y documentos         | Persistente. Inclúyelo en los respaldos                  |
| `document-jobs`    | Trabajos temporales del renderizador       | Regenerable                                              |
| `android-releases` | APK publicados (versión actual y anterior) | Regenerable. En el disco interno, fuera de los respaldos |

Los nombres de los volúmenes, los servicios y el proyecto `photos-prod` forman parte de la identidad de los datos. No los cambies en una instalación existente.

### Variables

| Variable                                                                                | Uso                                                                                                               |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `WEB_ORIGINS`                                                                           | Obligatoria. Origen HTTPS exacto de tu dominio, por ejemplo `https://photos.example.org`.                         |
| `POSTGRES_PASSWORD`, `PROD_MIGRATION_DATABASE_URL`                                      | Obligatorias y sensibles. Propietario de la base (`photos_owner`) y su URL para migraciones. Usan la misma clave. |
| `PROD_DATABASE_URL`                                                                     | Obligatoria y sensible. Rol `photos_app` sin permisos de migración, con otra clave.                               |
| `JWT_SECRET`                                                                            | Obligatoria y sensible. Secreto aleatorio de al menos 43 caracteres `A-Z a-z 0-9 _ -`.                            |
| `MEDIA_VOLUME_ID`                                                                       | UUID generado una sola vez. Activa el volumen `media` y se conserva con los datos.                                |
| `PHOTOS_ADMIN_EMAIL`, `PHOTOS_ADMIN_PASSWORD`                                           | Opcionales. Crean la primera cuenta de administración.                                                            |
| `WEB_PORT`                                                                              | Opcional. Puerto de loopback para el proxy TLS.                                                                   |
| `PHOTOS_EDGE_SUBNET`, `PHOTOS_TLS_PROXY_IP`, `PHOTOS_WEB_IP`                            | Opcionales. Red Docker interna entre el proxy, `web` y `api`. Cámbialas juntas solo si chocan con otra red.       |
| `TAKEOUT_INBOX`, `TAKEOUT_INBOX_OWNER`                                                  | Opcionales. Importación desde una carpeta del servidor. Sin ellas, la función queda desactivada.                  |
| `ANDROID_ORIGINS`, `ANDROID_PUBLIC_DOWNLOAD`, `ANDROID_APP_ID`, `ANDROID_SIGNER_SHA256` | Opcionales. App Android. Consulta [Aplicación Android](#aplicación-android).                                      |

Genera los secretos y el UUID con `openssl rand -hex 32` y `cat /proc/sys/kernel/random/uuid`, o con Node: `node -p "require('node:crypto').randomBytes(32).toString('hex')"` y `node -p "require('node:crypto').randomUUID()"`. Las claves hexadecimales evitan tener que escapar caracteres en las URL de PostgreSQL. Conserva `POSTGRES_DB` y `POSTGRES_USER` con sus valores predeterminados: las concesiones publicadas usan el rol `photos_app`.

### Proxy TLS y direcciones de confianza

`web` solo acepta la IP del cliente (`X-Real-IP`) y el esquema HTTPS (`X-Forwarded-Proto`) cuando llegan desde la puerta de enlace de la red `edge` (`PHOTOS_TLS_PROXY_IP`). Ese es el origen de las conexiones del proxy del anfitrión al puerto publicado en loopback. La API solo confía en la dirección de `web` (`TRUSTED_PROXIES`, que por omisión toma `PHOTOS_WEB_IP`). Ejemplo para Nginx en el anfitrión:

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-Proto https;
    # Photos aplica sus propios límites por ruta.
    client_max_body_size 0;
    proxy_request_buffering off;
    proxy_read_timeout 320s;
}
```

Si el inicio de sesión responde `HTTPS_REQUIRED`, la conexión del proxy no llega desde la puerta de enlace esperada. Comprueba que reenvía a `127.0.0.1` y que `PHOTOS_TLS_PROXY_IP` coincide con la puerta de enlace de la red `edge`.

## En Private Server

Private Server instala y actualiza Photos desde **Despliegues** a partir del repositorio, la rama y `docker-compose.prod.yml`. La extensión opcional `x-private-server` de ese archivo describe de forma declarativa lo que el panel puede automatizar: el servicio y el puerto web, el perfil `processing`, qué variables se generan al instalar y cuáles introduce el administrador, la red del proxy, la propiedad de los volúmenes, el rol de PostgreSQL con permisos limitados, la tarea de migraciones y la inicialización del volumen. `x-private-server-imports` indica dónde puede montar en solo lectura los discos para importar. Compose ignora ambas extensiones y el resto de esta guía no las necesita.

El panel genera las dos conexiones de PostgreSQL, la clave de firma y la identidad de almacenamiento, deriva el origen HTTPS del dominio privado elegido y reasigna las direcciones de la red `edge`. Al actualizar conserva el proyecto, su carpeta de datos y sus variables: no regenera contraseñas, secretos ni el UUID. Para crear la primera cuenta, usa el correo y la contraseña indicados en el formulario al registrarte. La documentación de Private Server describe la instalación del servidor, el almacenamiento y la publicación.

## En otro servidor Linux o en un mini-PC

El procedimiento es el mismo en cualquier servidor con Docker Compose, incluido un futuro mini-PC. Clona el repositorio en la revisión que quieras instalar y trabaja desde su raíz. Define la ubicación del archivo de entorno y las opciones de Compose en cada terminal:

```sh
PROD_ENV="$HOME/.config/photos/prod.env"
prod=(-f docker-compose.prod.yml --env-file "$PROD_ENV" --profile processing)
```

### Primera instalación

Rellena `$PROD_ENV` con permisos `600`. Después prepara PostgreSQL, crea el rol `photos_app` con la clave de `PROD_DATABASE_URL`, aplica las migraciones y las concesiones e inicializa el volumen. Las migraciones históricas que conceden permisos buscan `photos_app`, por eso el rol se crea antes de migrar.

```sh
docker compose "${prod[@]}" build
docker compose "${prod[@]}" up -d --wait db
read -rs -p 'Clave de photos_app (la de PROD_DATABASE_URL): ' APP_PASSWORD; echo
docker compose "${prod[@]}" exec -T db psql -X -v ON_ERROR_STOP=1 -U photos_owner -d photos \
  -v app_password="$APP_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE photos_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'photos_app') \gexec
SQL
unset APP_PASSWORD
docker compose "${prod[@]}" run --rm --build migrate
docker compose "${prod[@]}" exec -T db psql -X -v ON_ERROR_STOP=1 -U photos_owner -d photos \
  < infrastructure/postgres/photos-app-grants.sql
docker compose "${prod[@]}" run --rm --no-deps api node apps/api/dist/modules/storage/cli.js init
docker compose "${prod[@]}" up -d --wait
```

Comprueba el código de salida de cada comando antes de continuar. Todos los pasos se pueden repetir: el rol solo se crea si falta, las migraciones aplicadas se omiten, las concesiones se vuelven a aplicar y la inicialización del volumen solo comprueba una biblioteca ya inicializada con el mismo UUID. La API y el worker usan `PROD_DATABASE_URL`. La conexión del propietario queda reservada para migrar y mantener.

### Actualizar

Haz una copia coordinada ([respaldos](backup.md)), conserva el archivo de entorno, el rol, su contraseña y los volúmenes, y detén la escritura antes de migrar:

```sh
git pull --ff-only
docker compose "${prod[@]}" build
docker compose "${prod[@]}" run --rm --build migrate status
docker compose "${prod[@]}" stop web api worker document-renderer
docker compose "${prod[@]}" run --rm --build migrate
docker compose "${prod[@]}" exec -T db psql -X -v ON_ERROR_STOP=1 -U photos_owner -d photos \
  < infrastructure/postgres/photos-app-grants.sql
docker compose "${prod[@]}" up -d --wait
```

`migrate status` muestra las migraciones pendientes sin aplicarlas. Después abre `https://tu-dominio/api/v1/ready`: devuelve 503 si faltan migraciones, concesiones o el montaje del volumen.

### Importar desde una carpeta del servidor

Es opcional. Crea un archivo de Compose propio junto al de producción, por ejemplo `docker-compose.imports.yml`, con la carpeta del anfitrión que quieras ofrecer en solo lectura, y añádelo a las opciones con otro `-f`:

```yaml
services:
  api:
    volumes:
      - /ruta/del/anfitrion/importaciones:/var/lib/photos/imports:ro
```

Define `TAKEOUT_INBOX=/var/lib/photos/imports` y, si la cuenta no es el administrador inicial, `TAKEOUT_INBOX_OWNER`. [Importaciones](imports.md)

### Mover una instalación a otro equipo

Instala Docker en el equipo nuevo, copia el archivo de entorno sin cambiar ningún valor y recupera el dump de PostgreSQL y el volumen `media` desde la copia coordinada antes del primer arranque. Conserva `MEDIA_VOLUME_ID`, que identifica la biblioteca. Después sigue el procedimiento de actualización. [Respaldos y recuperación](backup.md)

## Aplicación Android

Cada despliegue de Photos tiene su propia app Android, con una identidad permanente guardada en PostgreSQL, y la distribuye desde el propio servidor: las apps instaladas consultan `GET /api/v1/android/release` y descargan `GET /api/v1/android/release/apk`. La administración genera y publica cada versión con el botón **Generar y publicar APK**, que atiende un equipo de compilación emparejado. El servidor no compila ni firma: recibe el APK y lo verifica antes de publicarlo. El proceso completo está en la [guía de Android](mobile.md#generar-y-publicar-apk).

> **Sin secretos de firma en el despliegue.** Las claves de firma viven solo en el equipo de compilación y en su copia de recuperación. No las pongas en el archivo de entorno, en el servidor ni en Private Server.

| Variable                  | Uso                                                                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ANDROID_ORIGINS`         | Opcional. Orígenes `https://` de la WebView, separados por comas. Vacía equivale a `https://localhost`; `none` desactiva el acceso desde la app. No puede repetir un origen de `WEB_ORIGINS`.                                               |
| `ANDROID_PUBLIC_DOWNLOAD` | Opcional, `false` por omisión. Con `true`, el manifiesto y el APK se descargan sin sesión. Actívalo solo si el servidor únicamente es accesible desde la red de casa o la VPN.                                                              |
| `ANDROID_APP_ID`          | Opcional, de compatibilidad. Identificador que adopta la identidad al crearse si no hay ya una versión publicada (en ese caso se adopta el de esa versión). Sin valor, se genera uno propio. No sirve para cambiar una identidad existente. |
| `ANDROID_SIGNER_SHA256`   | Opcional. Huellas SHA-256 de firmante aceptadas. Vacía, la primera publicación fija el firmante.                                                                                                                                            |

`docker-compose.prod.yml` fija además `ANDROID_RELEASES_DIR=/var/lib/photos/android-releases` sobre el volumen `android-releases`, y pasa a la API `APP_REVISION` y `APP_BRANCH` a partir de `PRIVATE_SERVER_SOURCE_COMMIT` y `PRIVATE_SERVER_SOURCE_REFERENCE`, para que el APK se compile con la misma revisión que la web desplegada. Fuera de Private Server puedes definir esas dos variables a mano; si quedan vacías, el equipo de compilación usa el último cambio aprobado de la rama.

El volumen `android-releases` se declara en `x-private-server` como `temporary`, lo que requiere la versión 2 del contrato de Private Server: se conserva entre actualizaciones, no entra en los respaldos y se borra al eliminar el proyecto. Guarda como mucho la versión actual y la anterior. Tras perderlo, basta con volver a publicar. La identidad Android está en PostgreSQL y viaja con la copia de `db`.

Para una publicación de emergencia desde el servidor, copia al anfitrión la carpeta que genera `npm run android:release` (el APK y su `.release.json`) y ejecuta:

```sh
release="$HOME/photos-android-1.2.3"
docker compose "${prod[@]}" run --rm --no-deps -v "$release:/release:ro" api \
  node apps/api/dist/modules/android/cli.js publish \
  --apk /release/photos-1.2.3-<versionCode>.apk \
  --manifest /release/photos-1.2.3-<versionCode>.release.json \
  --notes-file /release/release-notes.md
```

El comando aplica las mismas comprobaciones que el botón y no cambia la versión publicada si alguna falla. `verify` comprueba sin publicar y `cleanup` borra los APK que ya no figuran en el índice.

La subida del APK desde la administración y los fragmentos de las cargas reanudables pasan por el proxy TLS del anfitrión. Con el ejemplo anterior (`client_max_body_size 0`) no hay que cambiar nada. Si tu proxy limita el cuerpo de las peticiones, admite al menos el tamaño del APK en `/api/v1/android/releases` y el tamaño de fragmento que devuelve la API (`chunkSize`) en `/api/v1/uploads/sessions/`. El Nginx de `web` ya aplica sus propios límites por ruta.

## Producción local en el puerto 8080

Usa este ensayo solo para validar la configuración en el portátil con PowerShell. El proyecto `photos-prod` usa configuración y datos propios. Empieza desde la raíz de Photos y define en cada terminal la ubicación de tu archivo de entorno y las opciones de Compose:

```powershell
$prodEnv = Join-Path $env:USERPROFILE '.photos-prod.env'
$prod = @('-f', 'docker-compose.prod.yml', '--env-file', $prodEnv, '--profile', 'processing')
```

Rellena `$prodEnv` a partir de [la plantilla de producción](../.env.prod.example) con `WEB_ORIGINS=http://localhost:8080` como único origen. Es la única excepción a HTTPS que admite la API en producción. Después prepara la base y arranca:

```powershell
docker compose @prod up -d --wait db
$appPassword = Read-Host 'Clave de photos_app (la de PROD_DATABASE_URL)'
"SELECT format('CREATE ROLE photos_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', :'app_password') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'photos_app') \gexec" |
  docker compose @prod exec -T db psql -X -v ON_ERROR_STOP=1 -U photos_owner -d photos -v "app_password=$appPassword"
Remove-Variable appPassword
docker compose @prod stop web api worker document-renderer
docker compose @prod run --rm --build migrate
Get-Content -Raw -LiteralPath 'infrastructure/postgres/photos-app-grants.sql' |
  docker compose @prod exec -T db psql -X -v ON_ERROR_STOP=1 -U photos_owner -d photos
docker compose @prod run --rm --no-deps --build api node apps/api/dist/modules/storage/cli.js init
docker compose @prod up -d --build --wait
```

Para actualizar el ensayo, repite los comandos desde `stop`. Para crear la primera cuenta, añade `PHOTOS_ADMIN_EMAIL` y `PHOTOS_ADMIN_PASSWORD` al mismo archivo de entorno y sigue la [guía del administrador inicial](security.md#administrador-inicial).

Abre `http://localhost:8080`. La [comprobación de disponibilidad](http://localhost:8080/api/v1/ready) comprueba el esquema familiar, el acceso a sus vistas y el volumen configurado con la conexión de la API. `docker compose @prod ps` muestra los servicios. `docker compose @prod stop` los detiene y conserva los datos.

### Comprobar la configuración antes de publicar

Comprueba las migraciones, la sesión HTTPS, las concesiones a la API y el acceso al volumen antes de cargar una biblioteca real. Consulta [respaldos](backup.md) y [almacenamiento](storage.md#activación-y-comprobación).
