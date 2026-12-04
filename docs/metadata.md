# Metadatos multimedia

## Evidencia de fase 0

Una parte de Takeout contenía 311 JPEG, 1 PNG, 117 MP4 y 429 JSON, unos 5,44 GB en total. Los 429 JSON se asociaron de forma inequívoca. Solo se estudió esa parte, con lectura de cabeceras, bloques PNG y nueve contenedores MP4. El estudio identificó 303 JPEG con EXIF, 5 con IPTC, 8 con XMP de ráfaga, 264 registros con ubicación en Takeout y 12 fotos archivadas. Hubo dos diferencias entre la fecha EXIF y Takeout. Se observaron orientaciones EXIF con valor 0. Un PNG suelto carecía de fecha de captura, cámara y ubicación. El vídeo de mayor tamaño rondaba los 259 MB. La decodificación completa y la extracción exhaustiva de etiquetas propietarias quedan pendientes.

## Contrato normalizado

`schemaVersion: 1` se valida con Zod en `packages/shared/src/media-metadata.ts`. La extracción de JPEG, PNG y MP4 devuelve el documento normalizado y las etiquetas privadas por separado. PostgreSQL conserva la versión operativa y la edición confirmada marca la copia JSON para sincronizar. El JSON original de Takeout conserva sus bytes y claves desconocidas. Si se vuelve a importar el mismo SHA-256, el catálogo conserva las correcciones manuales y registra la nueva procedencia por separado.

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

Fragmento sintético del contrato. El instante proviene del JSON de Takeout y su desplazamiento local queda desconocido.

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

Las comparaciones de captura toleran un segundo de diferencia y conservan ambos candidatos. El candidato de QuickTime requiere zona explícita para elegir un instante. La [estrategia de importación](imports.md) describe la asociación con las fuentes.

## Ejecutar y verificar

ExifTool y ffprobe se instalan en las imágenes de Docker. La ejecución tiene hasta 15 segundos y 2 MiB de salida por proceso. Linux añade límites de CPU y memoria virtual. Las herramientas se invocan en modo lectura según el [ADR 014](adr/014-extraccion-multimedia.md).

```sh
docker compose --profile test run -T --build --rm tools npm test
```

Para una comprobación manual con los binarios instalados en el anfitrión, ejecuta `npm run metadata -w @photos/api -- <original> <json-nuevo>`, con rutas absolutas privadas. El destino debe ser nuevo. En el contenedor se puede usar `node apps/api/dist/modules/metadata/cli.js <original> <json-nuevo>` con ambos archivos en una ruta privada montada. El JSON puede contener ubicación. Los metadatos crudos quedan disponibles a través del motor interno.
