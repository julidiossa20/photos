# Importación multimedia

## Google Takeout

### Desde Biblioteca

Abre **Biblioteca → Administrar → Seleccionar carpeta de Takeout**. Elige la carpeta `Takeout` o `Google Fotos` con sus subcarpetas y pulsa **Importar carpeta**. Photos recibe los JPEG, PNG, MP4 y JSON con sus rutas relativas, vincula los metadatos de Google y guarda los originales en el volumen privado. Las agrupaciones de origen aparecen en **Álbumes**.

La carga web admite hasta 50.000 archivos y 16 GiB por carpeta, con el límite de tamaño individual del servidor. Mantén la pestaña abierta hasta que termine el envío. El procesamiento del lote continúa en el servidor.

### Bandeja del servidor en Docker

1. Configura `TAKEOUT_INBOX_OWNER` con el correo de tu cuenta de Photos en el archivo `.env` y ejecuta `npm run docker:up`. La bandeja se monta en solo lectura y solo esa cuenta puede ver su contenido desde la aplicación.
2. Copia a `D:\photos\takeout-inbox` la carpeta completa `Takeout`, la carpeta `Google Fotos` con sus subcarpetas, o todos los ZIP de la misma exportación. En otras instalaciones usa el directorio `takeout-inbox` del proyecto.
3. En **Biblioteca → Importar desde Google Fotos**, actualiza la lista, selecciona las partes y pulsa **Revisar contenido**. Comprueba los recuentos antes de pulsar **Iniciar importación**. Photos guarda sus copias en el volumen privado, conserva los JSON y muestra las agrupaciones de origen en **Álbumes**.

La importación continúa si cierras la pestaña. Para reintentar un trabajo que terminó con errores, selecciona las mismas fuentes en el mismo orden sin cambiarlas. La CLI permite retomar un lote por UUID tras reiniciar la API.

El importador admite ZIP con ZIP64, carpetas y exportaciones en varias partes. El modo de simulación devuelve recuentos, faltantes, conflictos y tamaños sin conectarse a PostgreSQL ni escribir en la biblioteca.

El estudio encontró `Takeout/Google Fotos/`, con un espacio de no separación `U+00A0`, y el patrón `<nombre completo con extensión>.supplemental-metadata.json`. Conservar la ruta exacta y usar normalización Unicode solo para comparar candidatos. Empezar por el nombre completo en la misma carpeta y corroborar `title`. Evaluar variantes o coincidencias entre partes únicamente cuando haya evidencia suficiente. Registrar las asociaciones ambiguas y los JSON huérfanos para conciliación. Los medios sin JSON pueden conservar sus metadatos embebidos.

Las carpetas anuales sirven para el contexto cronológico. Las demás se conservan como agrupaciones de origen. Crear un álbum requiere evidencia o confirmación. Respetar `archived` cuando esté presente y conservar los bytes exactos de los JSON originales. Los [metadatos normalizados](metadata.md) describen cómo resolver candidatos y ausencias.

## Reanudación y seguridad

- Registrar el lote, la identidad de cada parte, el identificador de entrada y su ruta de origen. Registrar estados de entradas, progreso y resultado para retomar el trabajo pendiente. La cancelación debe preservar las entradas confirmadas.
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
