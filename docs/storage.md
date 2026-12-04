# Almacenamiento multimedia

La fase 1 incorpora el motor privado en `apps/api/src/modules/storage`. La entrega HTTP de originales y el catálogo corresponden a la fase 3. Véase el [ADR 013](adr/013-almacenamiento-multimedia.md).

## Directorio privado

La API admite una raíz persistente y configurable fuera del repositorio. Puede ser un volumen Docker o un directorio dedicado montado en el contenedor. Nginx carece de acceso al volumen. La fase de catálogo añadirá la comprobación de sesión y propiedad antes de entregar los archivos.

## Activación y comprobación

1. Añade a `.env` un `MEDIA_VOLUME_ID` UUID propio del entorno. Puedes generarlo con `node -p "require('node:crypto').randomUUID()"`. Guarda el UUID junto a la configuración respaldada.
2. Inicializa el volumen una sola vez. Compose lo monta en `/var/lib/photos/media`. El comando requiere un volumen vacío o uno que ya coincida con el UUID.

```sh
docker compose run --build --rm --no-deps api node apps/api/dist/modules/storage/cli.js init
docker compose run --rm --no-deps api node apps/api/dist/modules/storage/cli.js check
docker compose up -d --wait
```

La API sigue funcionando sin almacenamiento cuando `MEDIA_VOLUME_ID` está ausente. Con el almacenamiento activado, `/api/v1/ready` verifica el punto de montaje, la identidad y los permisos del volumen. Conserva el UUID al recrear contenedores. Si el volumen desaparece, restaura el montaje correspondiente antes de volver a inicializar.

Para un disco dedicado, prepara en el anfitrión un directorio privado que pertenezca al usuario `node` del contenedor y usa un archivo Compose adicional. Reutiliza los mismos archivos y opciones de Compose al ejecutar `init` y `check`.

```yaml
services:
  api:
    volumes:
      - type: bind
        source: /ruta/privada/photos
        target: /var/lib/photos/media
        bind:
          create_host_path: false
```

Con Node fuera de Docker, configura también `MEDIA_ROOT` como ruta absoluta a un directorio privado y existente. Ejecuta `npm run storage -w @photos/api -- init` y luego el mismo comando con `check`. `MEDIA_MAX_BYTES` limita cada original y por defecto admite hasta 2 GiB.

## Uso y mantenimiento

Con los escritores detenidos, ejecuta una inspección coordinada de PostgreSQL y el volumen:

```sh
node apps/api/dist/modules/media/cli.js inspect
```

La inspección solo lee. Enumera originales sin referencias y registros cuyos archivos faltan, compara tamaños y SHA-256 por flujo, y localiza derivados huérfanos o ausentes, JSON faltantes o pendientes y temporales de trabajo. El informe muestra recuentos y hasta 20 claves internas por categoría. Si se ejecuta con escrituras activas, una publicación en curso puede aparecer como inconsistencia transitoria. El borrado definitivo en la interfaz elimina el elemento del catálogo y conserva sus bytes.

El motor recibe un stream y el UUID interno de biblioteca. Devuelve SHA-256, tamaño, MIME, clave relativa y si reutilizó bytes existentes. `openOriginal` devuelve tamaño y un stream de lectura para el UUID y hash indicados. Quien lo consume debe leerlo o destruirlo para liberar el descriptor.

`npm exec -- vitest run apps/api/tests/storage.test.ts` ejecuta las pruebas del motor con datos sintéticos. La detección comprueba estructuras iniciales de JPEG, PNG y MP4, incluidos truncamientos detectables por esas estructuras. La decodificación completa, las variantes de formato y los metadatos técnicos quedan para sus fases.

El motor retira el temporal si el flujo falla o se cancela. Para temporales que queden tras una caída abrupta, detén todos los procesos que puedan escribir en el volumen y ejecuta la CLI con `clean-temporaries --offline`. El comando solo considera directorios de trabajo reconocibles y conserva los originales.

| Clave relativa                                  | Contenido                                                     |
| ----------------------------------------------- | ------------------------------------------------------------- |
| `originals/<library-id>/<hash-prefix>/<sha256>` | Original inmutable. El prefijo se deriva del hash.            |
| `metadata/<library-id>/<media-id>.json`         | Representación portable del catálogo.                         |
| `sources/<library-id>/<import-id>/`             | JSON de origen y referencias privadas a las entradas.         |
| `derivatives/`                                  | Miniaturas, vistas previas y versiones de vídeo regenerables. |
| `imports/`, `temporary/`                        | Insumos preparados y temporales de trabajo.                   |

PostgreSQL guardará claves relativas. Los segmentos físicos se derivarán de identificadores internos validados. El nombre y la ruta originales se conservarán como datos de procedencia. Los directorios se materializarán al incorporar sus flujos.

## Escritura e integridad

1. Verificar que la raíz configurada esté inicializada, identificada con un marcador de instalación y disponible para el usuario de la API. Una raíz ausente, vacía por montaje omitido o con identidad inesperada deberá producir un error explícito. Para un bind mount, evitar la creación implícita de la ruta del anfitrión.
2. Escribir un temporal exclusivo en el mismo sistema de archivos. Contar bytes, comprobar el tamaño esperado si existe, detectar la firma inicial del formato y calcular SHA-256 por flujo. La firma permite seleccionar el formato. Las comprobaciones de integridad estructural tienen su propio alcance.
3. Sincronizar los datos del temporal y publicar atómicamente mediante un enlace duro que falla si el destino existe. Si otro proceso ganó la publicación, comprobar que el objeto existente sea regular y verificar su tamaño y SHA-256 antes de reutilizarlo.
4. Ante interrupción, falta de permisos o espacio, conservar los originales publicados y limpiar solo los temporales propios. Validar claves y rechazar enlaces simbólicos en rutas de trabajo. Proteger los directorios frente a escritura por otros usuarios del sistema. Los medios que no soporten la publicación exclusiva deberán fallar de forma explícita.

La publicación atómica evita que un lector vea un original incompleto. El motor sincroniza también los directorios en Linux. En Windows, la sincronización de directorios queda fuera de esta implementación. La recuperación ante pérdida de energía en el disco definitivo requiere un ensayo específico.

## Deduplicación y recuperación

La deduplicación inicial compara bytes por SHA-256 dentro de una biblioteca. El **original físico** puede alimentar un **elemento de catálogo** con varias **apariciones de origen** y **membresías de álbum**. Al reutilizar el original se conservan nombres, rutas y metadatos de cada aparición. Las ráfagas, ediciones y archivos similares con bytes distintos conservan sus propios originales.

Publicar el archivo y confirmar el catálogo son operaciones separadas. A partir de la fase 3, después de publicar el original, una transacción registrará sus referencias y el trabajo pendiente de exportar su JSON. Un reintento reutilizará el original verificado. La reconciliación detectará filas sin archivo, originales sin referencia y JSON desactualizados. La limpieza de originales requerirá verificar referencias y aplicar una política aprobada.

El respaldo inicial debe cubrir el volumen privado y el [respaldo PostgreSQL](database.md#respaldo-y-restauración). Capturar un estado coherente, por ejemplo pausando escrituras durante una copia coordinada. Restaurar en un entorno separado y comprobar referencias, tamaños, hashes y relaciones. Los JSON individuales simplifican la recuperación de metadatos. Para recuperar usuarios y álbumes se requiere el catálogo o un manifiesto que preserve sus relaciones.
