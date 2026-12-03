# Metadatos multimedia

## Evidencia de fase 0

Una parte de Takeout contenía 311 JPEG, 1 PNG, 117 MP4 y 429 JSON, unos 5,44 GB en total. Los 429 JSON se asociaron de forma inequívoca. Solo se estudió esa parte, con lectura de cabeceras, bloques PNG y nueve contenedores MP4. El estudio identificó 303 JPEG con EXIF, 5 con IPTC, 8 con XMP de ráfaga, 264 registros con ubicación en Takeout y 12 fotos archivadas. Hubo dos diferencias entre la fecha EXIF y Takeout. Se observaron orientaciones EXIF con valor 0. Un PNG suelto carecía de fecha de captura, cámara y ubicación. El vídeo de mayor tamaño rondaba los 259 MB. La decodificación completa y la extracción exhaustiva de etiquetas propietarias quedan pendientes.

## Contrato normalizado preliminar

`schemaVersion: 1` será un contrato Zod para la exportación portable. PostgreSQL será la fuente operativa. Una edición confirmada del catálogo programará la regeneración de su JSON. El JSON original de Takeout será un artefacto privado inmutable y conservará sus bytes y claves desconocidas.

| Grupo                    | Campos candidatos                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Identidad y presentación | ID, tipo, nombre original, título, descripción y estado de archivo.                                                       |
| Original                 | MIME detectado, formato, tamaño y SHA-256.                                                                                |
| Fechas                   | Instante de captura, hora local, desplazamiento original, creación de origen, importación y modificación de metadatos.    |
| Imagen y cámara          | Dimensiones, orientación, fabricante, modelo, ISO, apertura, exposición, distancia focal y objetivo.                      |
| Vídeo y audio            | Duración, códecs, cadencia, rotación y pistas de audio.                                                                   |
| Ubicación                | Latitud, longitud y altitud cuando exista evidencia válida.                                                               |
| Procedencia              | Fuentes por campo, candidatos y conflictos, etiquetas privadas de extracción, campos adicionales y versión del extractor. |

Los valores desconocidos serán anulables. El catálogo usará columnas relacionales para identidad, propiedad, cronología y otros filtros recurrentes. Las etiquetas variables, candidatos, conflictos y detalles técnicos poco consultados irán en JSONB. La API expondrá una proyección autorizada. El GPS y las etiquetas privadas quedan fuera de las respuestas generales.

Fragmento sintético del contrato preliminar. El instante proviene del JSON de Takeout y su desplazamiento local queda desconocido.

```json
{
  "schemaVersion": 1,
  "kind": "photo",
  "capturedAt": {
    "instant": "2025-01-15T12:00:00Z",
    "localTime": null,
    "offsetMinutes": null,
    "source": "takeout.photoTakenTime"
  },
  "location": null
}
```

## Resolución por campo

| Campo          | Prioridad                                                                                      |
| -------------- | ---------------------------------------------------------------------------------------------- |
| Captura        | Corrección explícita, `photoTakenTime` válido, fecha embebida interpretable, desconocida.      |
| Ubicación      | Corrección explícita, `geoData` válido, `geoDataExif` o GPS embebido válido, desconocida.      |
| Descripción    | Edición explícita, Takeout con texto, IPTC o XMP, desconocida.                                 |
| Datos técnicos | Extracción del original. Una orientación EXIF 0 queda registrada y se normaliza a desconocida. |

Tomar los timestamps Unix de Takeout en segundos y conservar `creationTime` como fecha de origen independiente. Conservar una hora local sin inferir su desplazamiento. La descarga, modificación del archivo e importación tienen fechas distintas de la captura. Conservar los candidatos en conflicto y la fuente elegida. Interpretar el patrón completo de ceros de Takeout como ausente cuando la evidencia lo respalde. Una latitud o longitud individual de cero es válida.

La fase 2 evaluará ExifTool en solo lectura y ffprobe para pistas y contenedores. El proceso de extracción deberá acotar tiempo, memoria y salida. Los argumentos se pasarán directamente al ejecutable. La [estrategia de importación](imports.md) describe la asociación con las fuentes.
