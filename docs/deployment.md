# Producción en Linux

Usa Docker Engine y Compose v2. Construye desde la raíz para que npm pueda resolver todos los workspaces. La API corre como usuario `node`, Nginx como usuario sin privilegios y PostgreSQL permanece en una red privada con volumen persistente. El contenedor web escucha en el puerto 8080 y Compose lo publica solo en loopback. Mantén un proxy HTTPS en el anfitrión antes de hacer público el servicio.

1. Prepara un archivo de entorno protegido fuera del repositorio. Configura `POSTGRES_DB`, `POSTGRES_USER` y `POSTGRES_PASSWORD` para el propietario. Define `PROD_MIGRATION_DATABASE_URL` con el propietario y `PROD_DATABASE_URL` con un rol separado, ambos hacia `db:5432`. Configura `WEB_ORIGINS` como origen HTTPS, `ANDROID_ORIGINS`, `JWT_SECRET` y, si corresponde, TTL y tamaño del pool. Usa contraseñas codificadas en URL si contienen caracteres reservados.
2. Arranca `db`, aplica migraciones y concede al rol de API CONNECT, USAGE en el esquema y SELECT, INSERT, UPDATE en tablas de la aplicación. Mantén DDL y permisos privilegiados en el rol de migración.
3. Configura el proxy TLS del anfitrión para reenviar al puerto loopback. Haz que sobrescriba `X-Forwarded-Proto` con el esquema validado y `X-Real-IP` con la IP del cliente. El proxy Nginx interno confía en la IP de gateway configurada para los metadatos de cliente y Express solo en la IP fija de Nginx. Comprueba la red y la IP real con una petición desde otro equipo antes de usar el rate limiting detrás del proxy.
4. Arranca los servicios, verifica salud y sesión vía HTTPS, y ensaya un respaldo y una restauración. Mantén el volumen entre actualizaciones.

```sh
docker compose --env-file /ruta/segura/photos.env -f docker-compose.prod.yml up -d --wait db
docker compose --env-file /ruta/segura/photos.env -f docker-compose.prod.yml --profile maintenance run --build --rm migrate
docker compose --env-file /ruta/segura/photos.env -f docker-compose.prod.yml up -d --build --wait
```

Nginx sirve las rutas SPA y reenvía `/api/`. Revisa si quieres restringir Swagger en el proxy de entrada. Esta configuración deja pendientes el dominio, los certificados y el despliegue público. Consulta [copias de seguridad](database.md).

Si una red fija coincide con una VPN u otro Compose, localiza el solapamiento con `docker network ls` y `docker network inspect`. Elige una subred libre y actualiza conjuntamente la subred, el gateway, la IP de `web` y `TRUSTED_PROXIES`. Para producción cambia también la IP de gateway usada en `set_real_ip_from` y en el `map` de [Nginx](../infrastructure/nginx/default.conf). Valida la IP cliente y HTTPS desde el punto de entrada TLS antes de usar el despliegue.

Compose concede 20 segundos al apagado de la API. El servidor permite hasta 15 segundos para cerrar conexiones y libera el pool al salir.
