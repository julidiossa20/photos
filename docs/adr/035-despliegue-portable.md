# 035 · Despliegue portable e integración opcional con Private Server

Estado propuesto, pendiente de aprobación del usuario.

## Contexto

Photos se instala hoy desde Private Server, pero debe poder ejecutarse en desarrollo, en otro servidor Linux con Docker Compose y en un futuro mini-PC sin cambios de código. La documentación describía un servidor concreto con sus direcciones de red, y el Compose de producción fijaba las direcciones de su red interna sin permitir cambiarlas. Private Server interpreta la extensión `x-private-server` con un esquema estricto, y las instalaciones existentes no deben reinstalarse ni regenerar secretos.

## Decisión

- `docker-compose.prod.yml` es la fuente única de la configuración de producción y funciona con Docker Compose estándar. Las rutas internas de los contenedores (`/var/lib/photos/media`, `/var/lib/photos/document-jobs`, `/var/lib/postgresql`) se mantienen estables. La ubicación física de los volúmenes la decide quien ejecuta Compose.
- Las direcciones de la red privada `edge` siguen con los mismos valores predeterminados, pero se pueden cambiar con `PHOTOS_EDGE_SUBNET`, `PHOTOS_TLS_PROXY_IP` y `PHOTOS_WEB_IP`. `TRUSTED_PROXIES` conserva su nombre y, por omisión, toma `PHOTOS_WEB_IP`. El código no incluye direcciones de confianza predeterminadas.
- `x-private-server` y `x-private-server-imports` se conservan como contrato declarativo opcional. Solo usan claves que el contrato vigente ya admite. Las variables que se generan automáticamente se declaran de forma explícita en `inputs` con la misma semántica que el panel deducía antes, para no depender de los nombres.
- La inicialización y las migraciones fuera de Private Server siguen el mismo orden que aplica el panel: crear `photos_app` si falta, ejecutar `migrate`, aplicar `infrastructure/postgres/photos-app-grants.sql` e inicializar el volumen. Todos los pasos son repetibles. [Despliegue](../deployment.md)
- La documentación de Photos no incluye direcciones, dominios ni rutas de una instalación concreta.

## Alternativas consideradas

- Quitar la IP fija de `web` y confiar en cualquier dirección privada: simplifica la red, pero amplía los interlocutores autorizados a reenviar la IP del cliente y el esquema HTTPS.
- Añadir claves nuevas a `x-private-server`: el esquema estricto del panel instalado rechazaría la revisión y obligaría a actualizar Private Server antes que Photos.

## Consecuencias

- Los nombres del proyecto, de los servicios, de los volúmenes y de las variables existentes no cambian. Una instalación actual se actualiza sin reinstalar y sin variables obligatorias nuevas.
- Sin variables nuevas, Compose produce la misma definición que antes.
- Un anfitrión independiente necesita su propio proxy TLS hacia `127.0.0.1:WEB_PORT`, como indica la guía.
- Photos declara la versión 1 del contrato sin la clave `version`. Como todas sus variables automáticas tienen semántica explícita, sigue siendo válido con un motor que ya no deduce nada por los nombres. `PHOTOS_ADMIN_PASSWORD_FILE` es una variable opcional normal: el panel no genera su valor y la cuenta inicial usa `PHOTOS_ADMIN_EMAIL` y `PHOTOS_ADMIN_PASSWORD`. Las claves de la versión 2 (`version`, `temporary` para `document-jobs` y `postgres.migrations`) se añadirán cuando todas las instalaciones ejecuten un Private Server que las admita.
