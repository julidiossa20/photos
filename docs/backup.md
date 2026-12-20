# Exportación y recuperación

## Exportación de una biblioteca

Con el volumen montado y PostgreSQL disponible, ejecuta la CLI compilada bajo el usuario de la API. Indica el UUID interno del propietario y un directorio nuevo cuyo padre ya exista. En Compose monta un destino de respaldo privado como segundo volumen, separado de `/var/lib/photos/media`. Para una captura coordinada, pausa las escrituras de API, importadores y worker mientras se exporta.

```sh
node apps/api/dist/modules/backup/cli.js export UUID_DEL_PROPIETARIO /respaldo/exportacion-001
node apps/api/dist/modules/backup/cli.js verify /respaldo/exportacion-001
```

La exportación contiene originales en `originals/<sha256>`, metadatos en `metadata/<id>.json` y JSON originales de Takeout en `sources/<import-id>/`. El catálogo incluye carpetas y jerarquía, álbumes, etiquetas y asociaciones, historial de edición, agrupaciones, reglas de álbumes inteligentes y Papelera. También conserva las fechas parciales y el historial de importación.

El manifiesto de una biblioteca personal es v1. El verificador actual lee las exportaciones v1 anteriores y las ampliadas. Comprueba los SHA-256 y las referencias sin PostgreSQL, usando un índice temporal privado en disco. `manifest.partial` indica una exportación interrumpida. Usa un directorio nuevo para cada exportación.

### Exportación portable del ecosistema

`backup export-family UUID_ADMINISTRADOR_FAMILIAR /respaldo/exportacion-familia` produce el formato portable v2 con alcance familiar (`scope: family`). Además del catálogo completo de Photos, incluye:

- El catálogo de Documents: carpetas y jerarquía, documentos con su nombre original y metadatos, estado de procesamiento y texto indexado, favoritos, solicitudes de eliminación, historial y retiradas de carpetas. Los originales se copian una sola vez por SHA-256, compartidos con las fotos que tengan el mismo contenido.
- Los datos completos de Home incluyen la moneda predeterminada, el país y la moneda de cada registro financiero, cuentas y saldos iniciales, transferencias y sus tasas, deudas y pagos con su historial de correcciones, así como las recetas y sus fotos propias, compras, facturas, presupuestos, metas y eventos.
- Las concesiones por aplicación (`application_access`) de las cuentas de la biblioteca familiar.

La exportación identifica su contenido de forma explícita en la primera línea del manifiesto, informa de archivos ausentes durante la copia de originales y se verifica con `backup verify`, que comprueba SHA-256 y las referencias entre Photos, Documents y Home sin PostgreSQL. La restauración (`backup restore ... --offline`) reconoce ambas versiones y repuebla además `documents`, `document_processing` y el esquema `home` junto a las concesiones por aplicación; las copias v1 de Photos v1.0.0 siguen restaurándose igual que antes.

La exportación contiene datos privados, incluidas las coordenadas e información original de Takeout cuando existen. Cifra el destino de respaldo y restringe su acceso. Una recuperación completa de la instalación usa también el dump de PostgreSQL, que conserva usuarios y relaciones de autenticación.

### Restaurar una biblioteca portable

Para una exportación completa de la biblioteca familiar, la persona operadora usa `backup export-family UUID_ADMINISTRADOR_FAMILIAR /respaldo/exportacion-001`. La cuenta indicada necesita una sesión activa en modo Administrador. Protege esa copia, que incluye las fotos restringidas. Usa la copia coordinada de PostgreSQL y del volumen para restaurar el ámbito familiar con sus cuentas, roles, permisos y decisiones de moderación. Una restauración portable se realiza sin conexión en un catálogo vacío y conserva las referencias directas de las fotos.

Prepara una instancia aislada con esquema actualizado, un volumen inicializado y una cuenta vacía. Monta la copia en un volumen independiente, preferiblemente en solo lectura. Mantén detenidos la API, el worker y los importadores del destino durante la recuperación.

```sh
node apps/api/dist/modules/backup/cli.js restore UUID_CUENTA_VACIA /respaldo/exportacion-001 --offline
node apps/api/dist/modules/media/cli.js inspect
```

La restauración verifica la exportación antes de escribir y vuelve a comprobar cada original al copiarlo por flujo. Mantiene los identificadores del catálogo, asigna la propiedad al catálogo de destino y conserva la identificación de los autores del historial. Una instalación con esos mismos identificadores ocupados rechaza la operación. Si se interrumpe antes de confirmar el catálogo, el inventario puede mostrar archivos sin vínculo. Un reintento reutiliza las copias que coinciden por SHA-256.

Al finalizar, comprueba los álbumes, el historial y Papelera. El worker genera de nuevo los derivados. La copia coordinada es la vía para recuperar cuentas y reanudar trabajos que dependan de archivos de preparación.

## Copia coordinada

La copia coordinada conserva Photos y Documents, incluidas las cuentas, permisos, aportaciones, solicitudes, historial, texto indexado y estados. Un original compartido aparece una sola vez en el volumen. El formato portable v2 exporta ahora el ecosistema familiar completo, mientras que v1 sigue siendo una exportación de Photos y conserva su lector y restauración.

Authentication y Home se recuperan con el mismo dump y, en la exportación portable v2, también viajan explícitamente el esquema `home` y las asignaciones `application_access` junto a las tablas históricas. Verifica los pagos vinculados y las asignaciones documentales tras restaurar y antes de reabrir el acceso.

En Home, compara saldos de cuentas, capital pendiente, transferencias anuladas y pagos corregidos con el respaldo de origen. Las copias portables anteriores que contienen datos de Home recuperan la moneda que tenían configurada. COP se recupera con país Colombia, EUR con España y las demás monedas con Otro.

1. Detén la entrada de escritura, los importadores, el worker y `document-renderer`. Mantén PostgreSQL disponible para el dump.
2. Usa `pg_dump --format=custom` con el rol de respaldo. En Windows, escribe el archivo dentro del contenedor antes de copiarlo para preservar su formato binario. [Comandos PostgreSQL](database.md#respaldo-y-restauración).
3. Copia el volumen privado completo desde su montaje. Conserva propietario, permisos y el marcador `.photos-volume`. Guarda el dump, el volumen y la configuración de esa misma captura. Protege las copias con cifrado y conserva al menos una copia en otro disco.
4. Genera hashes de los artefactos de respaldo y guarda una exportación verificada de las bibliotecas que quieras contrastar después de restaurar.

Con los servicios de escritura detenidos, la CLI puede empaquetar el dump y el volumen juntos. El destino debe ser un directorio nuevo fuera del volumen. Antes de restaurar PostgreSQL, verifica y desempaqueta la copia en un directorio nuevo.

```sh
node apps/api/dist/modules/backup/cli.js export-ecosystem /respaldo/postgres.dump /respaldo/copia --offline
node apps/api/dist/modules/backup/cli.js verify-ecosystem /respaldo/copia
node apps/api/dist/modules/backup/cli.js unpack-ecosystem /respaldo/copia /respaldo/restauracion --offline
```

El desempaquetado prepara `postgres.dump`, el directorio `volume` y el indicador `restore.ready`. Aplica al volumen restaurado la propiedad del usuario de la API y conserva su marcador `.photos-volume`.

## Ensayo de restauración

1. Usa un proyecto Compose, base, volumen y puerto independientes. Restaura el dump con `pg_restore --exit-on-error` en la base vacía. Copia el volumen a su nuevo montaje antes de arrancar la API y conserva su UUID de configuración.
2. Ejecuta `storage check`, comprueba `/api/v1/ready` y exporta una biblioteca restaurada. Comprueba SHA-256 de originales, metadatos, membresías y referencias de importación contra la copia verificada.
3. Prueba inicio de sesión, miniaturas, reproducción y una descarga autenticada. Puedes ejecutar `processing retry <propietario> <id>` y el worker para regenerar derivados.
4. Para una recuperación de producción, rota el secreto JWT y revoca las sesiones recuperadas antes de admitir tráfico. Haz este cambio en la instalación restaurada. Documenta el tiempo de recuperación y el estado del respaldo antes de retirar una copia anterior.

Tras recuperar una copia anterior a Documents, aplica las migraciones y concesiones antes de arrancar la API nueva. Para regenerar vistas y texto documental de una biblioteca restaurada ejecuta `node apps/api/dist/modules/processing/cli.js retry-documents UUID_BIBLIOTECA` con el worker detenido y luego arráncalo. El volumen temporal `document-jobs` puede empezar vacío. Una tarea restaurada que figure en curso volverá a estar disponible para reintento tras vencer su plazo.

### Ensayo reproducible con datos sintéticos

Desde la raíz, elige un proyecto y un nombre de contenedor nuevos si repetiste el ensayo. `db-test` usa almacenamiento efímero. `photos_restore` es una segunda base vacía dentro de ese PostgreSQL. `restored` es una copia independiente del directorio multimedia. El programa de prueba verifica el host y la base de origen antes de escribir.

```sh
docker compose -p photos-a-recovery --profile test run -d --name photos-a-recovery-fixtures --build tools sleep 900
docker exec photos-a-recovery-fixtures sh -lc 'npm run build:packages && npm exec -- tsx apps/api/tests/recovery-rehearsal.ts prepare'
docker compose -p photos-a-recovery exec -T db-test pg_dump -U photos_test -d photos_test --format=custom --file=/tmp/photos-recovery.dump
docker exec photos-a-recovery-fixtures cp -a /tmp/photos-recovery/live /tmp/photos-recovery/volume-copy
docker compose -p photos-a-recovery exec -T db-test createdb -U photos_test photos_restore
docker compose -p photos-a-recovery exec -T db-test pg_restore -U photos_test --exit-on-error --no-owner --dbname=photos_restore /tmp/photos-recovery.dump
docker exec photos-a-recovery-fixtures cp -a /tmp/photos-recovery/volume-copy /tmp/photos-recovery/restored
docker exec photos-a-recovery-fixtures npm exec -- tsx apps/api/tests/recovery-rehearsal.ts verify
```

La preparación crea un administrador y un familiar sintéticos, importa un PNG y un MP4 con Takeout y comparte un álbum mediante el permiso de una carpeta principal. Cuando termina, se puede copiar el catálogo y el volumen sin escrituras concurrentes. La verificación compara el catálogo exportado, comprueba los manifiestos y los SHA-256, inicia sesiones nuevas, comprueba el permiso heredado y regenera los derivados tras apartar la copia anterior. [Resultados históricos](stability.md#restauración-y-rendimiento).

El ensayo de la [consolidación 00–11](evolution/consolidation-00-11.md#validación-funcional-y-recuperación) verificó una copia coordinada con cuentas, permisos y moderación, además del SHA-256 de sus originales.
