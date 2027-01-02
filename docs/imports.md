# Importación multimedia

## Google Takeout

### Desde Biblioteca

Abre **Importaciones → Carpetas y ZIP**. Selecciona la carpeta normal, la carpeta de Takeout o los ZIP. Photos prepara los archivos y presenta el inventario antes de confirmar. Selecciona **Solo en Fotografías**, álbumes existentes, un álbum nuevo o la estructura de origen cuando esté disponible. La API guarda los destinos confirmados y registra el resultado de cada entrada. [Guía de importación](user-guide/imports.md)

La carga web admite hasta 50.000 archivos y 16 GiB por carpeta, con el límite individual del servidor. Los ZIP se reciben por separado, con un máximo de 128 partes, 2 GiB por parte y 128 GiB en total. PostgreSQL conserva el manifiesto y el estado. Los archivos de trabajo quedan bajo `imports/<id>`. La preparación tiene un periodo inicial de 48 horas y una cuota. La limpieza vuelve a comprobar el tamaño y SHA-256 de los originales confirmados y conserva los insumos cuya eliminación no pueda verificarse. [ADR de preparación](adr/023-preparacion-de-importaciones.md)

La recepción exige un tamaño declarado y verifica que el volumen tenga libre al menos el doble de ese tamaño más 128 MiB. La API conserva el límite de cinco minutos para recibir cada solicitud. Una carpeta de 16 GiB necesita unos 458 Mbit/s durante cinco minutos antes de contar la sobrecarga. Para conexiones lentas o lotes grandes, usa la bandeja o la CLI con las partes montadas en el servidor.

### Archivos en el servidor

Para importar ZIP en varias partes desde el servidor, usa la [CLI de importación](#uso-de-la-cli). La bandeja opcional permite seleccionar en la web carpetas o ZIP que un operador ya copió al servidor. Un despliegue que la necesite debe configurar `TAKEOUT_INBOX` y `TAKEOUT_INBOX_OWNER` en la API y montar un directorio de solo lectura. Fuera de Private Server, añade el montaje con un archivo de Compose propio. [Importar desde una carpeta del servidor](deployment.md#importar-desde-una-carpeta-del-servidor)

#### Discos conectados mediante Private Server

`docker-compose.prod.yml` declara la extensión opcional `x-private-server-imports` (`service: api`, `target: /var/lib/photos/imports`, `key: TAKEOUT_INBOX`). Photos solo indica la ruta interna y la variable. Private Server la usa para añadir un montaje `bind` de solo lectura de su carpeta de importaciones con propagación `rslave` y asignar `TAKEOUT_INBOX`. Las versiones anteriores del panel y Docker Compose ignoran la clave. `TAKEOUT_INBOX_OWNER` toma `PHOTOS_ADMIN_EMAIL` si no se indica otra cuenta.

El operador monta cada disco desde **Almacenamiento → Importaciones locales**. Private Server lo monta en una subcarpeta `<etiqueta>-<uuid corto>` de su carpeta de importaciones con `ro,nosuid,nodev,noexec` (y `noload` en ext3/ext4) y nunca ofrece el disco del sistema, el swap ni el almacenamiento registrado. Gracias a `rslave`, el disco aparece en el contenedor sin reiniciarlo.

- `listTakeoutInbox` identifica como disco cada carpeta de primer nivel con un dispositivo distinto al de la bandeja. Ofrece el disco completo (`disk: true`) y sus carpetas o ZIP de primer nivel como `Disco/Carpeta`, dentro del máximo de 128 fuentes.
- `resolveTakeoutSources` rechaza con `409 TAKEOUT_SOURCE_OVERLAP` una selección que combine un disco y alguna de sus carpetas.
- El recorrido omite entradas ocultas y de sistema (`System Volume Information`, `$RECYCLE.BIN`, `RECYCLER`, `lost+found`, `Thumbs.db`, `desktop.ini`) y salta enlaces o archivos especiales en lugar de abortar.
- Se mantienen los límites de 50.000 entradas, 128 GiB por trabajo y 2 GiB por entrada. Un disco mayor se importa por carpetas.
- Si el disco se desmonta durante un trabajo, las lecturas fallan y el trabajo queda con errores o interrumpido. Tras volver a montarlo, **Reintentar importación** conserva lo confirmado.
- En ext4 el contenedor (uid 1000) solo lee los archivos con permiso de lectura para otros usuarios.

El estudio encontró `Takeout/Google Fotos/`, con un espacio de no separación `U+00A0`, y el patrón `<nombre completo con extensión>.supplemental-metadata.json`. Conservar la ruta exacta y usar normalización Unicode solo para comparar candidatos. Empezar por el nombre completo en la misma carpeta y corroborar `title`. Evaluar variantes o coincidencias entre partes únicamente cuando haya evidencia suficiente. Registrar las asociaciones ambiguas y los JSON huérfanos para conciliación. Los medios sin JSON pueden conservar sus metadatos embebidos.

Las carpetas anuales sirven para el contexto cronológico. Las demás se conservan como agrupaciones de origen. Crear un álbum requiere evidencia o confirmación. Respetar `archived` cuando esté presente y conservar los bytes exactos de los JSON originales. Los [metadatos normalizados](metadata.md) describen cómo resolver candidatos y ausencias.

## Reanudación y seguridad

El navegador puede enviar carpetas normales, carpetas Takeout y varias partes ZIP. Las partes ZIP se conservan en `imports/<job>/archives` con un manifiesto y su SHA-256. Al reenviar una parte ya recibida, Photos detecta el hash y evita duplicarla.

- PostgreSQL conserva el identificador, la selección de fuentes, el inventario, el resultado y los errores por entrada. Un trabajo sin su bloqueo activo se identifica como interrumpido. Las revisiones e importaciones iniciadas por web usan un bloqueo consultivo común.
- `GET /api/v1/takeout` devuelve los últimos 20 trabajos propios. `GET /api/v1/takeout/{id}/entries` pagina el resultado por archivo. Los POST `/{id}/retry` y `/{id}/cancel`, bajo el mismo prefijo, reintentan con las fuentes conservadas o solicitan detenerse entre archivos. Una carga multipart interrumpida antes de completar su manifiesto debe enviarse de nuevo. El reintento de un trabajo conserva lo confirmado y no reanuda bytes de HTTP.
- En **Importaciones**, el historial muestra los recuentos por resultado y permite consultar o descargar cada informe privado. **Reintentar importación** reaprovecha las fuentes completas. **Cancelar importación** solicita detenerse entre archivos y conserva lo guardado. Para identificar cargas incompletas sin retirarlas, usa la inspección de almacenamiento con los escritores detenidos.
- Reutilizar el [flujo de publicación y reconciliación](storage.md#deduplicación-y-recuperación). Una repetición de la misma entrada debe conservar una sola aparición de origen. Si se agrega otra parte, reevaluar los huérfanos y ambiguos.
- Tratar el archivo comprimido como entrada no confiable. Rechazar rutas absolutas, segmentos de escape, enlaces y colisiones. Limitar entradas, bytes descomprimidos reales y proporción de compresión. Validar tamaños e integridad mientras se leen los flujos. Los nombres de entrada quedan fuera de las rutas físicas de escritura.
- Proteger por propietario los lotes, informes y sus archivos. Evitar PII, coordenadas, URL de origen y rutas internas en logs. Usar material sintético para las pruebas. Un ensayo manual con archivos personales requiere una ubicación privada y un entorno aislado.

## Uso de la CLI

En Docker, ejecuta la CLI compilada dentro de un contenedor de API con las partes montadas en una ruta privada de solo lectura y el [volumen inicializado](storage.md#activación-y-comprobación).

```sh
node apps/api/dist/modules/imports/cli.js inspect /ingesta/parte-001.zip /ingesta/parte-002.zip
node apps/api/dist/modules/imports/cli.js run <owner-uuid> <job-uuid> /ingesta/parte-001.zip /ingesta/parte-002.zip
```

Repite `run` con el mismo UUID y las partes originales en el mismo orden para reanudar. Las entradas confirmadas conservan su resultado. Una cancelación conserva lo confirmado. Las fuentes agregadas después de iniciar el lote se procesan con otro UUID. Los JSON con asociación dudosa permanecen fuera de los metadatos aplicados automáticamente. Una importación completa de archivos personales requiere autorización y almacenamiento de prueba independiente.

El lector incremental usa yauzl para ZIP64 y Node para comprobar CRC y límites. Permite hasta 128 partes, 50.000 archivos y 128 GiB declarados en total. El máximo por entrada es 2 GiB y la proporción de compresión se limita a 500. Los JSON leídos se limitan a 64 KiB por archivo y su conservación en un lote está limitada a 16 MiB. La simulación del ZIP real volvió a encontrar 429 originales y sus 429 asociaciones.

## Archivos sueltos

La API recibe un archivo por solicitud en `POST /api/v1/media/upload`. Usa `application/octet-stream`, un nombre codificado en `X-Photos-Filename`, un UUID por archivo en `X-Photos-Upload-Id` y el número de bytes en `X-Photos-Size` o `Content-Length`. La sesión web requiere el origen y la cabecera CSRF habituales. Android usa Bearer. El [cliente Fetch](../packages/api-client/src/index.ts) expone `uploadFile`.

El límite de la API es `MEDIA_MAX_BYTES` y el de Nginx para esta ruta es 2 GiB. La API admite dos cargas simultáneas por proceso y el plazo de recepción es de cinco minutos con el volumen habilitado. Un archivo se reintenta completo con el mismo UUID. La reanudación por bloques depende de la fase de sincronización.

En `/library/manage`, la cuenta puede consultar el espacio de sus originales y el estado reciente de sus lotes Takeout. La biblioteca admite selección, movimiento a la papelera y restauración conjunta. La descarga de varios originales en web usa descargas individuales y puede requerir autorización del navegador.

Para un lote local, monta los insumos como solo lectura y pasa una o varias rutas de archivos o carpetas. Volver a pasar el mismo lote y las mismas rutas conserva las apariciones confirmadas.

```sh
node apps/api/dist/modules/media/cli.js add <owner-uuid> <batch-uuid> /ingesta/foto.jpg /ingesta/carpeta
```
