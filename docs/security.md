# Seguridad

## Cuenta y sesiones

Argon2id protege la contraseña. El registro acepta únicamente nombre, correo y contraseña. Devuelve 204 para un correo nuevo o existente. El inicio de sesión usa el mismo error para usuario ausente y contraseña incorrecta, y verifica un hash auxiliar si no encuentra la cuenta. Las cuentas nuevas tienen rol USER. La API lee el rol actual de PostgreSQL y reserva `/users/admin` a ADMIN.

El JWT HS256 dura cinco minutos de forma predeterminada. Se validan firma, emisor, audiencia, caducidad y canal. La API verifica que la sesión no esté revocada y recupera solo el perfil público. Cada refresh token tiene 256 bits aleatorios y se almacena como hash SHA-256. La renovación bloquea la fila de la sesión, marca el token como consumido y emite otro. Presentar un token consumido revoca la sesión completa. El cierre revoca la sesión. La duración de la familia es absoluta y viene de `REFRESH_TTL_SECONDS`.

El navegador usa cookies HttpOnly y SameSite Strict, con rutas limitadas y fecha de vencimiento. Las cookies son Secure en producción y también en desarrollo cuando la conexión llega por HTTPS a través de un proxy confiable. Cada POST web requiere un Origin exacto de la configuración y `X-CSRF-Protection: 1`. Fetch coordina login, renovación y cierre con Web Locks. En navegadores sin esa API el cliente usa una concesión temporal con IndexedDB. Tras tomar el bloqueo, consulta el perfil para aprovechar una renovación ya completada por otra pestaña. Si ambos mecanismos están indisponibles, conserva el inicio y cierre explícitos y evita renovar sin coordinación.

Antes de renovar, la web marca la operación pendiente con un indicador local que carece de credenciales. Ante un resultado incierto intenta cerrar la sesión y pide iniciar sesión de nuevo. Android usa Bearer, conserva el access token en memoria y retira el refresh anterior de Keystore antes de transmitirlo. Si pierde la respuesta, intenta revocar la familia y solicita otro inicio. Si el almacenamiento seguro falla, la renovación se interrumpe y el cliente conserva las garantías del servidor. El puente usa AES-GCM y guarda el refresh en un archivo atómico privado excluido del backup.

## Operación

Helmet, CORS con lista explícita, validación Zod, límite de 16 KiB, consultas parametrizadas y límites globales y de credenciales protegen HTTP. Los logs llevan un identificador de solicitud, método, código y duración. Excluyen cuerpos, credenciales y cabeceras privadas. Pino también tiene reglas de redacción. Express confía en el proxy configurado por IP. Nginx fija las cabeceras reenviadas en el enlace privado. Consulta [despliegue](deployment.md) para el punto de entrada TLS del anfitrión.

Usa secretos aleatorios y separados por ambiente. Para rotar `JWT_SECRET`, actualiza el archivo seguro y recrea el contenedor. Los JWT anteriores dejan de ser válidos y las sesiones activas pueden renovar. Para invalidar también los refresh tokens, revoca las sesiones de forma explícita con una operación revisada. Ante una filtración de PostgreSQL, rota también las credenciales de los roles y revisa los accesos.

El límite global es de 300 peticiones por minuto por IP. Registro e inicio de sesión comparten 20 peticiones cada 15 minutos. La renovación tiene un límite propio de 60 peticiones cada cinco minutos y comparte contador entre web y Android. Usa la IP resuelta a través del proxy autorizado. Un bloqueo estricto por cuenta permitiría que un tercero bloqueara a una persona conociendo su correo. Para una sola instancia se mantiene el límite IP y se revisarán señales por cuenta antes del registro público. Hace falta un almacén compartido cuando se despliegue más de una réplica y se necesiten cuotas consistentes.

Consulta la [retención de sesiones](database.md#retención-de-sesiones) y las tareas requeridas [antes de abrir el registro](roadmap.md).

## Registro, sesiones y recuperación

### Administrador inicial

Configura `PHOTOS_ADMIN_EMAIL` en `.env`. Con Docker iniciado, ejecuta este comando desde la raíz y elige una contraseña en la terminal.

```sh
docker compose exec api node apps/api/dist/modules/auth/account-cli.js bootstrap-admin
```

Para configurar ambos valores en `.env`, usa `PHOTOS_ADMIN_EMAIL` y `PHOTOS_ADMIN_PASSWORD`. Esta contraseña se aplica durante la inicialización, una sola vez. Después se puede retirar la variable y recrear el contenedor. Cambiarla en `.env` después del alta no cambia la contraseña de la cuenta.

Para instalaciones automatizadas, monta un archivo privado en `.photos-secrets/admin-password` y configura `PHOTOS_ADMIN_PASSWORD_FILE=/run/photos-secrets/admin-password`. El contenedor de API debe tener permiso de lectura. El arranque crea la cuenta inicial o recupera la cuenta del mismo correo, revoca sus sesiones y registra el alta una sola vez por base de datos. Retira el archivo y la referencia al archivo después de validar el acceso. El rol y la contraseña quedan en la base de datos, con Argon2id para la contraseña.

Si configuras las dos fuentes de contraseña, el archivo privado tiene prioridad. Las variables del contenedor pueden consultarse con permisos de Docker.

En **Perfil → Cuentas familiares**, el administrador puede elegir una cuenta y confirmar su propia contraseña para asignarle una temporal. Se audita quién la cambió y se cierran las sesiones de la cuenta afectada. La persona puede cambiar su contraseña en **Perfil** después de ingresar. Las cuentas administradoras se recuperan desde mantenimiento.

### Recuperar una cuenta existente

En producción `REGISTRATION_ENABLED` vale `0` por defecto. Habilítalo con `1` durante una ventana de alta controlada y vuelve a cerrarlo al terminar. Desde **Perfil** se pueden ver hasta 100 sesiones activas y revocar una sesión remota. La API verifica propiedad y aplica CSRF al canal web.

Para recuperar una cuenta, un operador debe verificar la identidad del solicitante. Desde la raíz del proyecto y con Docker en ejecución, puedes usar su correo o UUID.

```sh
docker compose exec api node apps/api/dist/modules/auth/account-cli.js reset-password cuenta@example.test
```

La terminal oculta la contraseña y pide confirmarla. Una automatización puede pasar la contraseña por stdin con `docker compose exec -T` desde un gestor de secretos. La operación usa Argon2id y revoca las sesiones activas en la misma transacción. `account_audit` registra revocaciones remotas y restablecimientos con usuario, acción y hora.

Para dar el rol de administrador a una cuenta existente y verificada por el operador, ejecuta `docker compose exec api node apps/api/dist/modules/auth/account-cli.js grant-admin cuenta@example.test`. La primera asignación revoca las sesiones y queda en la auditoría. `TAKEOUT_INBOX_OWNER` autoriza el uso de la bandeja de Takeout. El rol se controla en PostgreSQL. Revertir la migración de auditoría de administradores requiere conservar los eventos existentes, ya que el esquema anterior no admite esa acción.

`MEDIA_QUOTA_BYTES` limita originales únicos por biblioteca y aplica a subidas e importaciones. Producción usa 100 GiB por defecto. Los límites de importación, de almacenamiento temporal y del proxy se controlan por separado. Este contador incluye originales retenidos tras el borrado del catálogo.

La recuperación por correo y MFA dependen de la estrategia de alta. Para un entorno doméstico privado puede usarse la recuperación por operador y el control de acceso de la VPN. Para registro público define primero el proveedor de correo, la verificación y el segundo factor, incluidos los códigos de recuperación.
