# PostgreSQL y TypeORM

Compose ejecuta PostgreSQL 18 en su red interna. El volumen monta `/var/lib/postgresql`, ruta que agrupa los datos versionados de las imágenes 18. Cada entorno mantiene su propio volumen. Los UUID se generan en Node y los timestamps se guardan como `timestamptz`.

- `users` contiene el correo normalizado único, nombre, rol y hash Argon2id. Un índice único parcial permite un solo ADMIN.
- `import_jobs` e `import_entries` conservan trabajos y resultados por archivo. Al borrar un elemento del catálogo se retira la referencia al elemento de la entrada, y su resultado histórico sigue disponible.
- `sessions` referencia usuarios y registra canal, caducidad y revocación.
- `refresh_tokens` referencia sesiones y conserva hashes y su fecha de consumo para detectar reutilización.

Las PK y el correo tienen índices propios. Se indexan las FK y el vencimiento de sesiones. Las restricciones viven en PostgreSQL. `synchronize` permanece en false.

Cada proceso abre como máximo `DB_POOL_MAX` conexiones (10 por omisión). `DB_CONNECT_TIMEOUT_MS` (5000 por omisión, entre 1000 y 60000) limita tanto la apertura de una conexión como la espera de una conexión libre del pool. Cada consulta se corta a los 10 s. En Linux abrir una conexión tarda milisegundos y, con el límite de 300 peticiones por minuto y dos subidas simultáneas, 30 peticiones concurrentes esperan bastante menos de 5 s. En un PostgreSQL nativo de Windows cada conexión nueva puede tardar más de un segundo y abrirse en serie; si aparecen errores internos por `connection timeout`, sube `DB_CONNECT_TIMEOUT_MS` (por ejemplo a 15000) en ese entorno.

Registra cada migración en `apps/api/src/database/data-source.ts`. Antes de aplicarla revisa SQL, bloqueos, rollback y compatibilidad. `npm run db:migrate` aplica las pendientes y `DB_ALLOW_REVERT=yes` habilita una reversión explícita desde npm. La primera reversión elimina las tablas. Prueba cambios que puedan perder datos en una copia antes de ejecutar.

Para seeds configura `SEED_EMAIL`, `SEED_NAME` y `SEED_PASSWORD` solo en desarrollo y ejecuta `npm run db:seed`. El comando crea un USER mediante el hash de la API. Usa el [registro del administrador inicial](security.md#administrador-inicial) para dar de alta esa cuenta.

## Catálogo multimedia

La migración de fase 3 crea `media_objects`, `media` y `media_sources` sin modificar registros existentes. Un original y su elemento de catálogo son únicos por propietario y SHA-256. Cada aparición conserva sus metadatos de origen y etiquetas privadas. El [ADR del catálogo](adr/015-catalogo-multimedia.md) explica el flujo recuperable.

Con el [volumen inicializado](storage.md#activación-y-comprobación), la API admite `GET /api/v1/media`, `GET /api/v1/media/:id` y `GET /api/v1/media/:id/original`. El listado acepta los campos `sortAt` y `cursorId` juntos, con los valores devueltos en `nextCursor`. La respuesta oculta el GPS y las etiquetas privadas. Las solicitudes de originales admiten rangos de bytes simples.

Para procesar JSON pendientes, ejecuta el reconciliador. Añade `--rebuild` si necesitas regenerar las representaciones desde el catálogo, por ejemplo tras restaurar PostgreSQL.

```sh
docker compose run --rm --no-deps api node apps/api/dist/modules/media/cli.js reconcile
```

Si falta un original, la API responde que está ausente. Restaura sus bytes desde el respaldo. Un original que quedó publicado antes de fallar la transacción puede reutilizarse al reintentar la importación. La reversión de la migración elimina las tres tablas multimedia y requiere autorización explícita y un respaldo revisado.

### Álbumes

`albums` guarda la información y portada de cada álbum. `album_media` enlaza elementos con varios álbumes sin duplicar originales. Las claves foráneas compuestas exigen que álbum, portada y elemento pertenezcan a la misma cuenta. Eliminar un álbum retira sus membresías y conserva los originales. Las agrupaciones de origen de Takeout se convierten en álbumes únicamente por acción explícita. Las carpetas anuales ordenan la biblioteca.

### Búsqueda y lugares

La biblioteca combina texto, álbum, estado, tipo, fecha de captura, cámara, dispositivo y presencia de ubicación. PostgreSQL indexa el nombre, título y descripción con GIN y busca palabras con la configuración `simple`. Las fechas incluyen ambos días indicados en UTC y excluyen capturas desconocidas. El dispositivo Takeout se conserva en las nuevas normalizaciones. El catálogo no atribuye dispositivos a los registros anteriores que carezcan de ese campo.

El filtro de lugares consulta la presencia de ubicación en PostgreSQL. Las coordenadas se consultan desde el visor por acción del propietario. La integración con mapas requiere una fuente de mapas y una evaluación de privacidad antes de activarse.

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

## Revisar y reprocesar GPS

Empieza por **Lugares → Revisar coordenadas GPS**. Para contrastar por lotes con los archivos, usa el entorno habitual de mantenimiento del catálogo con la base y el volumen correctos. La cuenta indicada debe tener una sesión activa en modo Administrador. Haz un respaldo antes de aplicar cambios.

```sh
npm run catalog -w @photos/api -- gps-preview UUID_ADMIN - 10
npm run catalog -w @photos/api -- gps-apply UUID_ADMIN - 10 CONFIRMACION_DEL_INFORME
```

La simulación compara los candidatos guardados y los JSON de Takeout asociados que siguen disponibles con el GPS extraído de una copia temporal del original, después de comprobar el SHA-256. El informe incluye coordenadas. Guárdalo de forma privada. Los resultados `no-gps`, `manual`, `ambiguous` y `unreadable` requieren revisión o quedan como están.

Puedes usar el cursor `next` del informe en lugar de `-` para revisar la página siguiente o reanudar después de una pausa. El tamaño admite entre 1 y 25 archivos. Para aplicar, repite el cursor y el tamaño de la simulación con su valor `confirmation`. Photos vuelve a comparar el lote y solo aplica coincidencias deterministas respaldadas por el archivo. Si cambió una revisión o se perdió el acceso, vuelve a simular en lugar de reutilizar la confirmación. El informe de aplicación distingue cambios, archivos omitidos y copias de metadatos pendientes. La operación conserva originales, hashes, candidatos de procedencia e historial.

## Respaldo y restauración

Usa formato custom y protege el archivo. Con los clientes PostgreSQL instalados y las credenciales en `.pgpass` o un servicio equivalente:

```sh
pg_dump --format=custom --file=photos.dump --dbname=service=photos_backup
pg_restore --list photos.dump
pg_restore --exit-on-error --no-owner --dbname=service=photos_restore_empty photos.dump
```

También puedes ejecutar `pg_dump` y `pg_restore` dentro del servicio `db` con `docker compose exec`. Si transfieres archivos binarios en Windows, crea el dump dentro del contenedor con `--file` y usa `docker compose cp`. Restaura primero en una base vacía y verifica cuentas, recuentos y una sesión de prueba. Evita restaurar con opciones destructivas sobre una base activa.

## Instalación inicial consolidada

En una base de pruebas vacía, configura la conexión del propietario y ejecuta `npx tsx apps/api/src/database/cli.ts status`. La respuesta JSON enumera las migraciones pendientes por nombre. Ejecuta `npm run db:migrate` y vuelve a consultar el estado. Debe devolver `{"pending":[]}`. El servicio de migración de Compose acepta el mismo argumento `status`.

Si aparece un historial incompatible o una base ocupada sin historial, detén la instalación. Comprueba el disco, la base y la versión de origen. Conserva la instalación anterior para abrir sus datos. Borrar el catálogo de migraciones impediría comprobar su procedencia.

Con el rol de aplicación creado, aplica el archivo de permisos de PostgreSQL con el propietario de la base. El worker necesita bloquear filas de la cola de similitud incluso cuando está vacía. La comprobación de disponibilidad multimedia hace un bloqueo con límite cero. Si recibes el código 42501, comprueba los permisos del rol restringido y la revisión del archivo de permisos antes de reintentar.
