# Despliegue de Photos

El [README](../README.md#qué-abrir-en-el-portátil) reúne los tres entornos del portátil. Esta guía cubre la actualización del servidor privado y la puesta en marcha de producción.

Nginx sirve Authentication en `/auth/`, Documents en `/documents/`, Home en `/home/` y Photos en sus rutas habituales. Al actualizar desde v1.0.0, prepara una copia coordinada, conserva el rol `photos_app`, aplica las migraciones y vuelve a ejecutar las concesiones publicadas. El perfil `processing` arranca el worker y `document-renderer`. Este último usa un volumen temporal propio y arranca sin red. Sin el perfil, las cargas se guardan y la preparación de vistas y texto queda pendiente. [Procesamiento y límites de Documents](evolution/phase-12-documents.md)

Tras actualizar una instalación, entra en Authentication como administrador para conceder Documents o Home a los familiares que deban usarlos. Usa el Centro de control para las concesiones de carpetas. El acceso a Photos conserva el alcance de la instalación anterior.

## Servidor privado en Windows

En este portátil, `D:\Server` contiene el portal, Nginx y los complementos de Docker Compose. Desde el portal se administran Photos Dev, Photos de producción y Portainer. El proceso de control arranca al iniciar sesión en Windows con la cuenta propietaria de Docker Desktop.

### Arrancar y actualizar

Abre Docker Desktop. Si el proxy está apagado, arráncalo en PowerShell:

```powershell
docker compose -f D:/Server/compose.yaml up -d
```

Entra en [Private Server](https://server.home.arpa/) y pulsa **Administrar**. La clave inicial se guarda en `D:\Server\data\portal\clave-panel.txt`. Cada tarjeta permite **Iniciar**, **Actualizar**, **Parar** y consultar **Registros**. Parar conserva los datos.

- **Photos Dev** usa la rama `develop` de GitHub. Abre `https://photos-dev.home.arpa`.
- **Photos** usa la rama `main` de GitHub. Abre `https://photos.home.arpa`. Su base y su biblioteca pertenecen al proyecto `photos-prod-server`.
- **Portainer** se abre en `https://admin.home.arpa` y usa sus propias credenciales.

**Iniciar** y **Actualizar** consultan el [repositorio de Photos en GitHub](https://github.com/julidiossa20/photos) y preparan la revisión en `D:\Server\projects`. La configuración privada de cada entorno queda en `D:\Server\data\portal`. Si GitHub no está disponible, los servicios que ya están en marcha siguen funcionando. **Parar** y **Registros** funcionan sin consultar GitHub. La guía de operación está en `D:\Server\docs\portal.md`.

Para activar o recuperar el administrador, configura `PHOTOS_ADMIN_EMAIL` y `PHOTOS_ADMIN_PASSWORD` en `D:\Server\data\portal\development.env` para **Photos Dev** o en `D:\Server\data\portal\production.env` para **Photos**. Pulsa **Actualizar** en su tarjeta y sigue el [flujo de Crear cuenta](security.md#administrador-inicial). Cada entorno tiene su propio administrador y su propia contraseña.

La vista previa privada también ocupa `localhost:8080` cuando está encendida. Si quieres ensayar producción en ese puerto, pulsa **Parar** en la tarjeta de **Photos Dev**. La instalación privada de producción sigue disponible en `https://photos.home.arpa`.

## Producción local en el puerto 8080

El proyecto `photos-prod` usa configuración y datos propios. Empieza en PowerShell, desde la raíz de Photos. Define en cada terminal la ubicación de tu archivo de entorno y las opciones de Compose:

```powershell
$prodEnv = Join-Path $env:USERPROFILE '.photos-prod.env'
$prod = @('-f', 'docker-compose.prod.yml', '--env-file', $prodEnv, '--profile', 'processing')
```

### Preparar una sola vez

Guarda estas variables en `$prodEnv`. Sustituye los marcadores por secretos distintos y guarda el archivo fuera de Git. Para generar contraseñas y el secreto de sesión puedes usar `node -p "require('node:crypto').randomBytes(32).toString('base64url')"`. Para generar el identificador de almacenamiento usa `node -p "require('node:crypto').randomUUID()"`.

```dotenv
POSTGRES_PASSWORD=CLAVE_PROPIETARIO
PROD_MIGRATION_DATABASE_URL=postgresql://photos_owner:CLAVE_PROPIETARIO@db:5432/photos
PROD_DATABASE_URL=postgresql://photos_app:CLAVE_APLICACION@db:5432/photos
JWT_SECRET=SECRETO_DE_SESION
MEDIA_VOLUME_ID=UUID_DEL_VOLUMEN
WEB_ORIGINS=http://localhost:8080
```

Arranca PostgreSQL y crea el rol de la API antes de aplicar las migraciones. Las migraciones históricas que conceden permisos buscan `photos_app` durante su ejecución.

```powershell
docker compose @prod up -d --wait db
docker compose @prod exec db psql -U photos_owner -d photos
```

Dentro de `psql`, crea el usuario que usará la API. Cuando `\password` pida la contraseña, usa `CLAVE_APLICACION` del archivo de entorno.

```sql
CREATE ROLE photos_app LOGIN;
\password photos_app
\q
```

Aplica las migraciones con la conexión del propietario, concede los permisos de la API e inicializa el volumen. Si personalizaste `POSTGRES_USER` o `POSTGRES_DB`, usa esos nombres en `psql`.

```powershell
docker compose @prod run --rm --build migrate
Get-Content -Raw -LiteralPath 'infrastructure/postgres/photos-app-grants.sql' |
  docker compose @prod exec -T db psql -X -v ON_ERROR_STOP=1 -U photos_owner -d photos
docker compose @prod run --rm --no-deps --build api node apps/api/dist/modules/storage/cli.js init
```

Comprueba el código de salida de cada comando antes de continuar. La API y el worker usan `PROD_DATABASE_URL` con `photos_app`. La conexión del propietario queda reservada para la preparación y el mantenimiento.

Para crear la primera cuenta, añade `PHOTOS_ADMIN_EMAIL` y `PHOTOS_ADMIN_PASSWORD` al mismo archivo de entorno y sigue la [guía del administrador inicial](security.md#administrador-inicial).

### Arrancar y actualizar

Tras preparar el entorno, arranca los servicios. Para actualizar una instalación existente, conserva el rol, su contraseña y el volumen. Haz una copia coordinada y detén la escritura de la API y el worker antes de migrar. Aplica el mismo archivo de permisos para reparar instalaciones en las que `photos_app` se creó después de migrar. El archivo concede los permisos explícitos del esquema vigente y se puede ejecutar otra vez.

```powershell
docker compose @prod up -d --wait db
docker compose @prod stop web api worker document-renderer
docker compose @prod run --rm --build migrate
Get-Content -Raw -LiteralPath 'infrastructure/postgres/photos-app-grants.sql' |
  docker compose @prod exec -T db psql -X -v ON_ERROR_STOP=1 -U photos_owner -d photos
docker compose @prod up -d --build --wait
```

Abre `http://localhost:8080`. Este acceso web por HTTP está limitado al ensayo con ese origen como único valor de `WEB_ORIGINS` y el puerto de Docker publicado en loopback. La [comprobación de disponibilidad](http://localhost:8080/api/v1/ready) comprueba el esquema familiar, el acceso a sus vistas y el volumen configurado con la conexión de la API. Si devuelve 503, revisa las migraciones, las concesiones y el montaje antes de abrir la aplicación al tráfico. `docker compose @prod ps` muestra los servicios. `docker compose @prod stop` los detiene y conserva los datos.

### Llevar producción a otro servidor

Usa el mismo Compose, una versión aprobada y secretos y volúmenes del servidor. Configura `WEB_ORIGINS` con el dominio HTTPS y un proxy del anfitrión que sobrescriba `X-Forwarded-Proto` y `X-Real-IP`. La web de Compose escucha solo en loopback. Valida el proxy, la sesión y una restauración antes de cargar una biblioteca real. Consulta [respaldos](backup.md) y [almacenamiento](storage.md#activación-y-comprobación).
