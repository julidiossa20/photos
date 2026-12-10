# Importación multimedia

## Google Takeout

### Desde Biblioteca

Abre **Biblioteca → Administrar → Seleccionar carpeta de Takeout**. Elige la carpeta `Takeout` o `Google Fotos` con sus subcarpetas y pulsa **Importar carpeta**. Photos recibe los JPEG, PNG, MP4 y JSON con sus rutas relativas, vincula los metadatos de Google y guarda los originales en el volumen privado. Las agrupaciones de origen aparecen en **Álbumes**.

La carga web admite hasta 50.000 archivos y 16 GiB por carpeta, con el límite individual del servidor. Mantén la pestaña abierta hasta confirmar el envío. La API guarda los archivos y un manifiesto bajo `imports/<id>` en el volumen multimedia. Cuando termina correctamente, retira esos archivos de trabajo. El original y los JSON conservados por el catálogo siguen en el volumen.

La recepción exige un tamaño declarado y verifica que el volumen tenga libre al menos el doble de ese tamaño más 128 MiB para la preparación. Esta comprobación inicial comparte el volumen con otras escrituras. La API conserva el límite de cinco minutos para recibir el cuerpo. Una carpeta de 16 GiB necesitaría aproximadamente 458 Mbit/s de transferencia durante esos cinco minutos, antes de contar la sobrecarga. Si la conexión es lenta o el lote es grande, usa la CLI con las partes montadas en el servidor. El proxy de la aplicación limita a 60 segundos la inactividad al recibir o reenviar la carpeta, y a 30 segundos la espera de respuesta del upstream.

### Archivos en el servidor

Para importar ZIP en varias partes desde el servidor, usa la [CLI de importación](#uso-de-la-cli). La bandeja opcional permite seleccionar en la web carpetas o ZIP que un operador ya copió al servidor. Un despliegue que la necesite debe configurar `TAKEOUT_INBOX` y `TAKEOUT_INBOX_OWNER` en la API y montar un directorio de solo lectura.

El estudio encontró `Takeout/Google Fotos/`, con un espacio de no separación `U+00A0`, y el patrón `<nombre completo con extensión>.supplemental-metadata.json`. Conservar la ruta exacta y usar normalización Unicode solo para comparar candidatos. Empezar por el nombre completo en la misma carpeta y corroborar `title`. Evaluar variantes o coincidencias entre partes únicamente cuando haya evidencia suficiente. Registrar las asociaciones ambiguas y los JSON huérfanos para conciliación. Los medios sin JSON pueden conservar sus metadatos embebidos.

Las carpetas anuales sirven para el contexto cronológico. Las demás se conservan como agrupaciones de origen. Crear un álbum requiere evidencia o confirmación. Respetar `archived` cuando esté presente y conservar los bytes exactos de los JSON originales. Los [metadatos normalizados](metadata.md) describen cómo resolver candidatos y ausencias.

## Reanudación y seguridad

El navegador puede enviar carpetas normales, carpetas Takeout y varias partes ZIP. Las partes ZIP se conservan en `imports/<job>/archives` con un manifiesto y su SHA-256. Al reenviar una parte ya recibida, Photos detecta el hash y evita duplicarla.

- PostgreSQL conserva el identificador, la selección de fuentes, el inventario, el resultado y los errores por entrada. Un trabajo sin su bloqueo activo se identifica como interrumpido. Las revisiones e importaciones iniciadas por web usan un bloqueo consultivo común.
- `GET /api/v1/takeout` devuelve los últimos 20 trabajos propios. `GET /api/v1/takeout/{id}/entries` pagina el resultado por archivo. Los POST `/{id}/retry` y `/{id}/cancel`, bajo el mismo prefijo, reintentan con las fuentes conservadas o solicitan detenerse entre archivos. Una carga multipart interrumpida antes de completar su manifiesto debe enviarse de nuevo. El reintento de un trabajo conserva lo confirmado y no reanuda bytes de HTTP.
- En **Importaciones**, la última carga muestra su estado, el total procesado y los fallos. **Reintentar importación** reaprovecha las fuentes completas que se conservaron. Si la carga quedó incompleta, vuelve a seleccionar la carpeta. **Cancelar importación** solicita detenerse entre archivos y conserva lo que ya se importó. El historial detallado queda para [Importaciones inteligentes](evolution/phase-05-smart-imports.md). Para identificar cargas incompletas sin retirarlas, usa la inspección de almacenamiento con los escritores detenidos.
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
