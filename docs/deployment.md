# Despliegue de Photos

El [README](../README.md#qué-abrir-en-el-portátil) reúne los tres entornos del portátil. Esta guía cubre la actualización del servidor privado y la puesta en marcha de producción.

Nginx sirve Authentication en `/auth/`, Documents en `/documents/`, Home en `/home/` y Photos en sus rutas habituales. Al actualizar desde v1.0.0, prepara una copia coordinada, conserva el rol `photos_app`, aplica las migraciones y vuelve a ejecutar las concesiones publicadas. El perfil `processing` arranca el worker y `document-renderer`. Este último usa un volumen temporal propio y arranca sin red. Sin el perfil, las cargas se guardan y la preparación de vistas y texto queda pendiente. [Procesamiento y límites de Documents](evolution/phase-12-documents.md)

Tras actualizar una instalación, entra en Authentication como administrador para conceder Documents o Home a los familiares que deban usarlos. Usa el Centro de control para las concesiones de carpetas. El acceso a Photos conserva el alcance de la instalación anterior.

## Private Server en el Samsung

El Samsung con Debian es el único servidor. Instala y actualiza las aplicaciones desde [Private Server](https://private-server.lan/) en **Despliegues**. Su dirección en la oficina es `192.168.8.195` y en WireGuard es `10.1.0.6`.

En **Nuevo despliegue** selecciona el [repositorio](https://github.com/julidiossa20/photos), la rama y la revisión. El panel lee `docker-compose.prod.yml` y su contrato. Elige un nombre, un dominio privado y una carpeta independiente en el WD. Para crear la primera cuenta, usa el correo y la contraseña indicados en el formulario al registrarte. Al actualizar, conserva el proyecto y su carpeta para mantener el PostgreSQL y el identificador de biblioteca.

El panel genera las dos conexiones con privilegios distintos, la clave de firma y la identidad inicial de almacenamiento. Usa el dominio para determinar el origen HTTPS. Para conservar ajustes anteriores, Compose sigue admitiendo las opciones de servicio personalizadas. Los valores omitidos se resuelven en cada servicio.

## Producción local en el puerto 8080

Usa este ensayo solo para validar la configuración en el portátil. La publicación se realiza desde el panel del Samsung.

El proyecto `photos-prod` usa configuración y datos propios. Empieza en PowerShell, desde la raíz de Photos. Define en cada terminal la ubicación de tu archivo de entorno y las opciones de Compose:

```powershell
$prodEnv = Join-Path $env:USERPROFILE '.photos-prod.env'
$prod = @('-f', 'docker-compose.prod.yml', '--env-file', $prodEnv, '--profile', 'processing')
```

### Preparar una sola vez

Guarda estas variables en `$prodEnv`. Sustituye los marcadores por secretos distintos y guarda el archivo fuera de Git. Para generar contraseñas y el secreto de sesión puedes usar `node -p "require('node:crypto').randomBytes(32).toString('base64url')"`. Para generar el identificador de almacenamiento usa `node -p "require('node:crypto').randomUUID()"`.

En [la plantilla de producción](../.env.prod.example) están las dos conexiones y los valores que debes sustituir en una instalación manual. Usa la misma contraseña de propietario en la URL de migraciones y en PostgreSQL. Conserva el UUID con los datos del disco. Private Server prepara estos valores al instalar desde el repositorio y obtiene el origen HTTPS del dominio. En la primera instalación puedes indicar el correo y la clave de administración para crear la cuenta desde Autenticación.

Arranca PostgreSQL y crea el rol de la API antes de aplicar las migraciones. Las migraciones históricas que conceden permisos buscan `photos_app` durante su ejecución.

```powershell
docker compose @prod up -d --wait db
docker compose @prod stop web api worker document-renderer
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

### Comprobar la configuración antes de publicar

Comprueba las migraciones, la sesión HTTPS, las concesiones a la API y el acceso al volumen antes de cargar una biblioteca real. Consulta [respaldos](backup.md) y [almacenamiento](storage.md#activación-y-comprobación).
