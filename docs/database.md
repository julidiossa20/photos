# PostgreSQL y TypeORM

Compose ejecuta PostgreSQL 18. El volumen monta `/var/lib/postgresql`, ruta que agrupa los datos versionados de las imágenes 18. Desarrollo y producción mantienen PostgreSQL en la red de Docker. Para usar Vite y Node en el anfitrión, el archivo opcional `docker-compose.local.yml` añade el puerto 54320 en loopback. Configura `DATABASE_URL` y `DB_POOL_MAX`. Los UUID se generan en Node y los timestamps se guardan como `timestamptz`.

- `users` contiene el correo normalizado único, nombre, rol y hash Argon2id.
- `sessions` referencia usuarios y registra canal, caducidad y revocación.
- `refresh_tokens` referencia sesiones y conserva hashes y su fecha de consumo para detectar reutilización.

Las PK y el correo tienen índices propios. Se indexan las FK y el vencimiento de sesiones. Las restricciones viven en PostgreSQL. `synchronize` permanece en false.

Registra cada migración en `apps/api/src/database/data-source.ts`. Antes de aplicarla revisa SQL, bloqueos, rollback y compatibilidad. `npm run db:migrate` aplica las pendientes y `DB_ALLOW_REVERT=yes` habilita una reversión explícita desde npm. La primera reversión elimina las tablas. Prueba cambios que puedan perder datos en una copia antes de ejecutar.

Para seeds configura `SEED_EMAIL`, `SEED_NAME` y `SEED_PASSWORD` solo en desarrollo y ejecuta `npm run db:seed`. El comando crea un USER mediante el hash de la API. Para crear un administrador, identifica una cuenta existente y verificada por UUID usando una conexión operativa autorizada. En una transacción revisa su identidad, actualiza explícitamente `users.role` a ADMIN con filtro por UUID, verifica que cambió una fila y registra la operación.

## Retención de sesiones

Las sesiones y sus tokens se conservan hasta siete días después de su caducidad absoluta. Durante la vigencia de la sesión, los tokens consumidos permiten detectar reutilización. La FK de PostgreSQL elimina los tokens en cascada cuando se depura su sesión. El comando usa el índice de vencimiento existente y puede volver a ejecutarse.

```sh
npm run db:prune-sessions
npm run db:prune-sessions -- --apply
```

La primera invocación informa el corte UTC y el recuento de candidatos. `--apply` elimina filas y muestra el número de sesiones eliminadas. Revisa el destino, el recuento y el respaldo antes de aplicar el cambio. Para producción, programa una ejecución diaria mediante el mecanismo operativo del anfitrión, con un usuario autorizado de mantenimiento y un archivo de entorno protegido.

```sh
docker compose --env-file /ruta/segura/photos.env -f docker-compose.prod.yml --profile maintenance run --rm migrate prune-sessions
docker compose --env-file /ruta/segura/photos.env -f docker-compose.prod.yml --profile maintenance run --rm migrate prune-sessions --apply
```

## Respaldo y restauración

Usa formato custom y protege el archivo. Con los clientes PostgreSQL instalados y las credenciales en `.pgpass` o un servicio equivalente:

```sh
pg_dump --format=custom --file=photos.dump --dbname=service=photos_backup
pg_restore --list photos.dump
pg_restore --exit-on-error --no-owner --dbname=service=photos_restore_empty photos.dump
```

También puedes ejecutar `pg_dump` y `pg_restore` dentro del servicio `db` con `docker compose exec`. Si transfieres archivos binarios en Windows, crea el dump dentro del contenedor con `--file` y usa `docker compose cp`. Restaura primero en una base vacía y verifica cuentas, recuentos y una sesión de prueba. Evita restaurar con opciones destructivas sobre una base activa.
