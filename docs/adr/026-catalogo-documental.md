# ADR 026 · Catálogos independientes con originales compartidos

## Contexto

Documents incorpora archivos privados en el mismo servidor y con las mismas cuentas que Photos. Un JPEG puede aparecer en las dos bibliotecas con permisos, nombres y estados independientes.

## Decisión

El frontend documental tiene su propio Vite y queda en `apps/documents-web`. Express monta `packages/documents-api` en la API existente. El punto de composición inyecta el contexto familiar, los errores y el almacenamiento. Los contratos, Fetch y los componentes visuales se reutilizan desde `packages/shared`, `packages/api-client` y `packages/ui`.

PostgreSQL separa las entradas de `media` y `documents`. Las claves compuestas impiden cruzar los árboles de carpetas. Ambos catálogos referencian `media_objects` por biblioteca y SHA-256. La migración asigna `photos` a las carpetas existentes y protege sus referencias. Las vistas de ámbito familiar y las transacciones conservan la identidad efectiva y su vigencia. Se conserva una sola cuota física.

El worker comparte una cola de archivos temporales con un procesador documental dedicado. Poppler, Tesseract y LibreOffice se ejecutan sin red, sin credenciales de PostgreSQL y sin acceso al volumen de originales. El worker existente valida los resultados antes de registrar el texto y las páginas. El navegador recibe imágenes PNG para las páginas y los bytes originales mediante descarga autorizada.

## Consecuencias

El respaldo integral combina el dump de PostgreSQL con el volumen privado. La exportación portable v1 continúa dedicada al catálogo fotográfico. La recuperación puede regenerar los derivados y el índice documental. Los costes de procesamiento se limitan a un documento a la vez. [Copia coordinada](../backup.md#copia-coordinada) · [Implementación de la fase](../evolution/phase-12-documents.md)
