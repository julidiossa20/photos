# Despliegue de Photos

El [README](../README.md#qué-abrir-en-el-portátil) reúne los tres entornos del portátil. Esta guía cubre la actualización del servidor privado y la puesta en marcha de producción.

## Servidor privado en Windows

En este portátil, `D:\Server` contiene el portal, Nginx y el complemento de Docker Compose de Photos. El código que se despliega está en `D:\photos`. La vista previa del servidor es `https://photos-dev.home.arpa` y guarda sus datos en el proyecto Docker `photos-dev`.

### Arrancar y actualizar

Si el proxy está apagado, arráncalo en PowerShell:

```powershell
docker compose -f D:/Server/compose.yaml up -d
```

Luego ejecuta este comando para arrancar Photos con el código actual o desplegar cambios nuevos:

```powershell
& D:\Server\scripts\photos-dev.ps1 -Action Update
```

Abre `https://photos-dev.home.arpa`. `Update` recompila el contenido presente en `D:\photos`, incluidos los cambios locales, y conserva usuarios y fotos. Para desplegar una versión que ya está en GitHub, actualiza primero el repositorio a esa versión y luego ejecuta `Update`. GitHub Actions ejecuta las comprobaciones al subir a `main`.

En el mismo comando, cambia `Update` por `Status` para ver el estado, `Logs` para ver errores o `Stop` para apagar solo Photos. Si el proxy devuelve **502**, empieza por `Status` y `Logs`. Los detalles de red, TLS y diagnóstico están en `D:\Server\docs\photos-dev.md`.

`https://photos.home.arpa` está reservado para una futura instalación de producción. La vista previa del servidor también ocupa `localhost:8080` cuando está encendida. Si quieres ensayar producción en ese puerto, detén la vista previa con `-Action Stop` antes de arrancar producción. El desarrollo de Vite y la preproducción local pueden seguir funcionando en sus puertos.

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

Arranca PostgreSQL, crea el esquema e inicializa el volumen multimedia. Los comandos deben terminar correctamente antes de seguir.

```powershell
docker compose @prod up -d --wait db
docker compose @prod run --rm --build migrate
docker compose @prod run --rm --no-deps --build api node apps/api/dist/modules/storage/cli.js init
docker compose @prod exec db psql -U photos_owner -d photos
```

Dentro de `psql`, crea el usuario que usará la API. Cuando `\password` pida la contraseña, usa `CLAVE_APLICACION` del archivo de entorno.

```sql
CREATE ROLE photos_app LOGIN;
\password photos_app
GRANT CONNECT ON DATABASE photos TO photos_app;
GRANT USAGE ON SCHEMA public TO photos_app;
GRANT SELECT, INSERT, UPDATE ON users, sessions, refresh_tokens, media_objects,
  media, media_sources, import_jobs, import_entries, processing_jobs, albums,
  album_media, account_bootstrap TO photos_app;
GRANT INSERT ON account_audit TO photos_app;
GRANT USAGE ON SEQUENCE account_audit_id_seq TO photos_app;
GRANT DELETE ON media, albums, album_media TO photos_app;
\q
```

Para crear la primera cuenta, añade `PHOTOS_ADMIN_EMAIL` y `PHOTOS_ADMIN_PASSWORD` al mismo archivo de entorno y sigue la [guía del administrador inicial](security.md#administrador-inicial).

### Arrancar y actualizar

Tras preparar el entorno, y después de cada cambio de versión, ejecuta:

```powershell
docker compose @prod up -d --wait db
docker compose @prod run --rm --build migrate
docker compose @prod up -d --build --wait
```

Abre `http://localhost:8080`. Este acceso web por HTTP está limitado al ensayo con ese origen como único valor de `WEB_ORIGINS` y el puerto de Docker publicado en loopback. La [comprobación de disponibilidad](http://localhost:8080/api/v1/ready) debe responder correctamente. `docker compose @prod ps` muestra los servicios. `docker compose @prod stop` los detiene y conserva los datos.

### Llevar producción a otro servidor

Usa el mismo Compose, una versión aprobada y secretos y volúmenes del servidor. Configura `WEB_ORIGINS` con el dominio HTTPS y un proxy del anfitrión que sobrescriba `X-Forwarded-Proto` y `X-Real-IP`. La web de Compose escucha solo en loopback. Valida el proxy, la sesión y una restauración antes de cargar una biblioteca real. Consulta [respaldos](backup.md) y [almacenamiento](storage.md#activación-y-comprobación).
