# Etiquetas privadas y fechas de captura con precisión parcial

## Decisión

La corrección parcial se guarda en el JSON editable con un valor de calendario y su precisión. Los instantes importados conservan el contrato existente y sus candidatos originales. PostgreSQL usa una misma clave de captura para la cronología y los filtros. Los límites de periodo acotan la búsqueda por índice y el filtro de fechas comprueba después que todo el intervalo conocido quede incluido.

Las etiquetas tienen identidad propia y relaciones con claves foráneas compuestas por propietario. Separarlas del JSON permite renombrarlas una vez y filtrar por sus asociaciones. Las ediciones escriben un historial privado junto con el cambio efectivo.

La confirmación de un lote compara la revisión de cada archivo bajo bloqueo. Si el archivo cambió después de revisar, se informa como conflicto. El identificador de operación y la huella de la solicitud permiten recuperar el mismo resultado al reenviar un lote tras un error de conexión.

El visor conserva la revisión que tenía al abrir el editor. Cada etiqueta elegida lleva también una revisión de nombre. Para borrar una etiqueta, la API calcula una confirmación a partir de su revisión y del conjunto de archivos asociados. Valida esa confirmación bajo el mismo bloqueo por propietario que usan las asociaciones y la eliminación de registros multimedia.

## Consecuencias

Los medios originales conservan sus bytes. La recuperación completa de etiquetas e historial requiere PostgreSQL y el volumen. La [ficha de la fase 03](../evolution/phase-03-tags-metadata.md#validación-y-recuperación) registra la migración, las pruebas y el alcance del formato portable.
