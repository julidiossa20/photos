# Extracción local de metadatos multimedia

**Estado** — Implementado en la fase 2.

## Contexto

La investigación encontró campos EXIF, IPTC y XMP en JPEG, y pistas, fechas y rotación en MP4. Los originales se conservan inmutables. Las etiquetas privadas requieren un tratamiento independiente del contrato portable.

## Decisión

Usar ExifTool para etiquetas embebidas y ffprobe para contenedores y pistas. Ambos se instalan desde Debian en las imágenes de API y pruebas. El contrato Zod versionado vive en el paquete compartido y la salida privada de los extractores queda en la API. El motor conserva las fuentes y normaliza campos ausentes y conflictos.

Invocar los binarios en modo lectura con argumentos fijos y sin shell. ExifTool omite la configuración de usuario. Para MP4, ffprobe fuerza el demultiplexor MOV, permite el protocolo local de archivo y desactiva referencias externas. Los procesos tienen límites de tiempo y salida. Docker y CI aplican también límites de CPU y espacio de direcciones con `prlimit`.

## Alternativas y coste

Un parser propio reduciría la imagen, pero tendría que interpretar EXIF, IPTC, XMP, contenedores y variantes de fabricantes. Las herramientas de Debian siguen el canal de actualizaciones de la imagen y requieren bibliotecas nativas adicionales. ExifTool se distribuye bajo los términos de Perl. FFmpeg tiene componentes LGPL y GPL según la compilación. Para distribuir la imagen fuera de uso personal hay que comprobar las condiciones aplicables a sus binarios.

FFmpeg se usa en las pruebas para generar medios sintéticos. La extracción usa ffprobe. La fase de procesamiento decidirá qué derivados generar y con qué recursos.
