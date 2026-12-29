# Seguridad

## Cuenta y sesiones

Argon2id protege la contraseña. El registro acepta únicamente nombre, correo y contraseña. El registro de cuentas familiares devuelve 204 para un correo nuevo o existente. El inicio de sesión usa el mismo error para usuario ausente y contraseña incorrecta, y verifica un hash auxiliar si no encuentra la cuenta. Las cuentas familiares tienen rol USER. La API lee el rol actual de PostgreSQL y reserva `/users/admin` a ADMIN.

El JWT HS256 dura cinco minutos de forma predeterminada. Se validan firma, emisor, audiencia, caducidad y canal. La API verifica que la sesión no esté revocada y recupera solo el perfil público. Cada refresh token tiene 256 bits aleatorios y se almacena como hash SHA-256. La renovación bloquea la fila de la sesión, marca el token como consumido y emite otro. Presentar un token consumido revoca la sesión completa. El cierre revoca la sesión. La duración de la familia es absoluta y viene de `REFRESH_TTL_SECONDS`.

El navegador usa cookies HttpOnly y SameSite Strict, con rutas limitadas y fecha de vencimiento. Las cookies son Secure en producción y también en desarrollo cuando la conexión llega por HTTPS a través de un proxy confiable. Cada POST web requiere un Origin exacto de la configuración y `X-CSRF-Protection: 1`. Fetch coordina login, renovación y cierre con Web Locks. En navegadores sin esa API el cliente usa una concesión temporal con IndexedDB. Tras tomar el bloqueo, consulta el perfil para aprovechar una renovación ya completada por otra pestaña. Si ambos mecanismos están indisponibles, conserva el inicio y cierre explícitos y evita renovar sin coordinación.

Antes de renovar, la web marca la operación pendiente con un indicador local que carece de credenciales. Ante un resultado incierto intenta cerrar la sesión y pide iniciar sesión de nuevo. Android usa Bearer, conserva el access token en memoria y retira el refresh anterior de Keystore antes de transmitirlo. Si pierde la respuesta, intenta revocar la familia y solicita otro inicio. Si el almacenamiento seguro falla, la renovación se interrumpe y el cliente conserva las garantías del servidor. El puente usa AES-GCM y guarda el refresh en un archivo atómico privado excluido del backup.

## Operación

Helmet, CORS con lista explícita, validación Zod, consultas parametrizadas y límites globales y de credenciales protegen HTTP. El límite general de JSON es de 16 KiB. La edición masiva de metadatos admite hasta 32 KiB tanto en Nginx como en Express. La importación tiene límites específicos. Los logs llevan un identificador de solicitud, método, código y duración. Excluyen cuerpos, credenciales y cabeceras privadas. Pino también tiene reglas de redacción. Express confía en el proxy configurado por IP. Nginx fija las cabeceras reenviadas en el enlace privado. Consulta [despliegue](deployment.md) para el punto de entrada TLS del anfitrión.

Usa secretos aleatorios y separados por ambiente. Para rotar `JWT_SECRET`, actualiza el archivo seguro y recrea el contenedor. Los JWT anteriores dejan de ser válidos y las sesiones activas pueden renovar. Para invalidar también los refresh tokens, revoca las sesiones de forma explícita con una operación revisada. Ante una filtración de PostgreSQL, rota también las credenciales de los roles y revisa los accesos.

El límite general es de 300 peticiones por minuto por IP. Las consultas GET y HEAD de miniaturas y vistas previas tienen un límite separado de 1.200 por minuto por IP y conservan la autenticación y la autorización del catálogo. Registro e inicio de sesión comparten 20 peticiones cada 15 minutos. La renovación tiene un límite propio de 60 peticiones cada cinco minutos y comparte contador entre web y Android. Usa la IP resuelta a través del proxy autorizado. Un bloqueo estricto por cuenta permitiría que un tercero bloqueara a una persona conociendo su correo. Para una sola instancia se mantiene el límite IP y se revisarán señales por cuenta antes del registro público. Hace falta un almacén compartido cuando se despliegue más de una réplica y se necesiten cuotas consistentes.

Consulta la [retención de sesiones](database.md#retención-de-sesiones) y las tareas requeridas [antes de abrir el registro](roadmap.md).

## Registro, sesiones y recuperación

### Contraseñas familiares

Las cuentas sin administración usan de 4 a 128 caracteres. Las cuentas administradoras requieren de 12 a 128. Una promoción revoca las sesiones y exige cambiar la contraseña antes de habilitar los privilegios. El cambio usa la política del rol vigente y vuelve a cerrar las sesiones de la cuenta.

Argon2id sigue verificando las credenciales. Al límite existente por IP se suma una espera progresiva por identidad, con una sola verificación simultánea por identidad. La espera comienza en el tercer fallo y crece de un segundo a cinco minutos. El contador por identidad se guarda en PostgreSQL con una clave derivada del correo mediante HMAC. Vence tras 15 minutos sin fallos y se comparte entre procesos. La admisión también limita las verificaciones en curso y el volumen global. Las contraseñas familiares cortas son una decisión del propietario para una instalación privada. Limitar intentos reduce el riesgo de adivinación y siguen siendo posibles contraseñas predecibles o reutilizadas.

Las vistas previas de solicitudes sirven derivados privados con `Cache-Control: private, no-store`. En Mi perfil el servidor vuelve a validar la sesión, la propiedad de la solicitud, los permisos de carpeta y el estado del original. Una vista previa de eliminación ignora únicamente la ocultación de esa solicitud.

Para autorizar cartografía o geocodificación, revisa [qué datos se envían a cada proveedor](adr/025-cartografia-y-geocodificacion.md). Cada autorización se aplica en el servidor.

## Administrador inicial

1. Define `PHOTOS_ADMIN_EMAIL` y `PHOTOS_ADMIN_PASSWORD` en el archivo de entorno de la API. Elige una contraseña nueva de 12 a 128 caracteres y ponla entre comillas simples si contiene caracteres como `$`. En [Private Server en el Samsung](deployment.md#private-server-en-el-samsung), introduce ambos datos en el formulario de la instalación inicial.
2. Aplica la configuración al mismo entorno donde vas a entrar. En desarrollo del portátil, vuelve a ejecutar `npm run dev` para aplicar el `.env` de la raíz. En producción, recrea el servicio API con el archivo de entorno de esa instancia. Con la sesión cerrada, abre **Crear cuenta** y usa el correo y la contraseña de ese archivo.
3. **Crear cuenta** inicia sesión al validar los datos. En el siguiente acceso, usa **Iniciar sesión** con esa contraseña.

Si el correo ya existía como USER y aún no hay administrador, el alta lo promueve conservando la cuenta y su biblioteca. Para cambiar la contraseña de un administrador existente, conserva su correo, actualiza la contraseña en el archivo de entorno y repite los tres pasos. El cambio conserva la cuenta, registra el evento y cierra sus sesiones anteriores. Si envías la contraseña que ya está activa, la cuenta conserva sus sesiones. Cambiar el correo configurado con un administrador ya existente no transfiere el rol. PostgreSQL permite un solo ADMIN por base.

Si el contenedor tiene montado el directorio de secretos, puedes usar `PHOTOS_ADMIN_PASSWORD_FILE=/run/photos-secrets/admin-password`. El archivo debe ser legible por el usuario de la API y tiene prioridad sobre `PHOTOS_ADMIN_PASSWORD`. Después de validar el acceso puedes retirar la contraseña de la configuración y reiniciar para cerrar esta vía de recuperación. El inicio de sesión sigue funcionando con el hash guardado en PostgreSQL.

Los endpoints de historial y control de importaciones consultan siempre el propietario de la sesión. Las transiciones de reintento y cancelación aplican CSRF en web y autenticación por canal. Las rutas físicas y los detalles de extractores quedan fuera de las respuestas de error por archivo.

En **Perfil → Cuentas familiares**, el administrador puede elegir una cuenta y confirmar su propia contraseña para asignarle una temporal. Se audita quién la cambió y se cierran las sesiones de la cuenta afectada. La persona puede cambiar su contraseña en **Perfil** después de ingresar.

### Recuperar una cuenta existente

En producción `REGISTRATION_ENABLED` vale `0` por defecto. El alta y la recuperación del administrador funcionan con ese valor. Para dar de alta a familiares, habilítalo con `1` en el entorno de la API, recrea el servicio y deja que cada persona use **Crear cuenta** con su propio correo y contraseña. Desde **Perfil** se pueden ver hasta 100 sesiones activas y revocar una sesión remota. La API verifica propiedad y aplica CSRF al canal web.

Como alternativa operativa para una cuenta familiar, el operador puede verificar la identidad del solicitante y ejecutar el comando contra el entorno donde está esa cuenta. Este ejemplo usa los contenedores de `npm run dev` y recibe un correo o un UUID. La cuenta administradora se recupera mediante **Crear cuenta** tras actualizar el entorno.

```sh
docker compose -f docker-compose.yml -f docker-compose.local.yml exec api node apps/api/dist/modules/auth/account-cli.js reset-password cuenta@example.test
```

La terminal oculta la contraseña y pide confirmarla. Una automatización puede pasar la contraseña por stdin con `docker compose exec -T` desde un gestor de secretos. La operación usa Argon2id y revoca las sesiones activas en la misma transacción. `account_audit` registra revocaciones remotas y restablecimientos con usuario, acción y hora.

`MEDIA_QUOTA_BYTES` limita originales únicos por biblioteca y aplica a subidas e importaciones. Producción usa 100 GiB por defecto. Los límites de importación, de almacenamiento temporal y del proxy se controlan por separado. Este contador incluye originales retenidos tras el borrado del catálogo.

La recuperación por correo y MFA dependen de la estrategia de alta. Para un entorno doméstico privado puede usarse la recuperación por operador y el control de acceso de la VPN. Para registro público define primero el proveedor de correo, la verificación y el segundo factor, incluidos los códigos de recuperación.
