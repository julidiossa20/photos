# Seguridad

## Cuenta y sesiones

Argon2id protege la contraseña. El registro acepta únicamente nombre, correo y contraseña. Devuelve 204 para un correo nuevo o existente. El inicio de sesión usa el mismo error para usuario ausente y contraseña incorrecta, y verifica un hash auxiliar si no encuentra la cuenta. Las cuentas nuevas tienen rol USER. La API lee el rol actual de PostgreSQL y reserva `/users/admin` a ADMIN.

El JWT HS256 dura cinco minutos de forma predeterminada. Se validan firma, emisor, audiencia, caducidad y canal. La API verifica que la sesión no esté revocada y recupera solo el perfil público. Cada refresh token tiene 256 bits aleatorios y se almacena como hash SHA-256. La renovación bloquea la fila de la sesión, marca el token como consumido y emite otro. Presentar un token consumido revoca la sesión completa. El cierre revoca la sesión. La duración de la familia es absoluta y viene de `REFRESH_TTL_SECONDS`.

El navegador usa cookies HttpOnly, SameSite Strict y Secure en producción, con rutas limitadas y fecha de vencimiento. Cada POST web requiere un Origin exacto de la configuración y `X-CSRF-Protection: 1`. Fetch usa cookies same-origin y Web Locks cuando está disponible para coordinar renovaciones entre pestañas. Android usa Bearer y conserva el access token solo en memoria. Guarda el refresh mediante un puente Capacitor sobre Android Keystore y las primitivas estándar AES-GCM, en un archivo atómico privado excluido del backup.

## Operación

Helmet, CORS con lista explícita, validación Zod, límite de 16 KiB, consultas parametrizadas y límites globales y de credenciales protegen HTTP. Los logs llevan un identificador de solicitud, método, código y duración. Excluyen cuerpos, credenciales y cabeceras privadas. Pino también tiene reglas de redacción. Express confía en el proxy configurado por IP. Nginx fija las cabeceras reenviadas en el enlace privado. Consulta [despliegue](deployment.md) para el punto de entrada TLS del anfitrión.

Usa secretos aleatorios y separados por ambiente. Para rotar `JWT_SECRET`, actualiza el archivo seguro y recrea el contenedor. Los JWT anteriores dejan de ser válidos y las sesiones activas pueden renovar. Para invalidar también los refresh tokens, revoca las sesiones de forma explícita con una operación revisada. Ante una filtración de PostgreSQL, rota también las credenciales de los roles y revisa los accesos.

El limitador vive en una instancia de Express. La verificación de correo, recuperación de contraseñas, MFA, auditoría ampliada y automatización del borrado de sesiones antiguas están pendientes. La prueba nativa de Keystore requiere emulador o dispositivo. Revisar antes de una exposición pública.
