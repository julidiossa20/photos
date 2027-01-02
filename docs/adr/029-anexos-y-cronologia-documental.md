# 029 · Anexos documentales y navegación cronológica

Estado propuesto para revisión.

## Contexto

Las facturas, certificados y reclamaciones suelen llegar con justificantes, traducciones o pruebas. Hasta ahora se guardaban como documentos sueltos o como relaciones genéricas. Las bibliotecas grandes, además, se recorrían por páginas con desplazamiento fijo, sin una forma rápida de llegar a un año o mes concreto.

## Decisión

**Anexos como filas de `documents`.** Un anexo es un documento normal con `annex_of`, `annex_kind`, `annex_label` y `annex_position`. Así reutiliza el almacenamiento, la deduplicación por SHA-256, el procesamiento, la búsqueda, el historial y la Papelera. Solo se admite un nivel: un anexo no puede tener anexos ni ser su propio principal. Vive en la carpeta de su principal y se mueve, archiva y organiza con él; la API responde 409 si se intenta por separado. Desvincular o convertir en independiente solo limpia las columnas y conserva el archivo. La vista `family_scope.documents` oculta a los miembros los anexos cuyo principal no está publicado o está en Papelera. Restaurar un anexo cuyo principal sigue en Papelera lo devuelve como documento pendiente de organizar.

**Descarga conjunta en ZIP.** `GET /documents/:id/bundle.zip` genera el archivo en streaming, sin compresión y sin ficheros temporales, con CRC-32 y tamaños en descriptores de datos y nombres UTF-8 saneados y únicos. Solo incluye los originales que la persona puede descargar.

**Cronología por cursor.** Con `order=date` y un criterio (`document`, `added` o `expiry`), la lista se ordena por el día del criterio de forma descendente y con los documentos sin fecha al final, desempatando por incorporación e identificador. Las páginas de 60 elementos usan un cursor opaco en lugar de desplazamiento, por lo que añadir o borrar documentos no duplica ni salta filas. `from=AAAA-MM` empieza en un mes y `from=none` muestra solo los documentos sin fecha. `GET /documents/periods` devuelve los recuentos por mes con los mismos filtros, y el criterio `added` usa la zona horaria del navegador cuando es válida. Los índices parciales sobre fecha de documento y vencimiento apoyan estas consultas.

**Interfaz.** La biblioteca de Documents separa la orquestación (`Library.tsx`) de la carga por cursor (`useDocumentCatalog`), los grupos por mes, la tabla, la barra de herramientas, los filtros, la selección por lotes y el índice temporal. Las preferencias de vista, los accesos rápidos y la posición de retorno se guardan en `localStorage` y `sessionStorage`, sin datos del servidor. Home consulta `GET /documents/:id/annexes` para mostrar los anexos autorizados de un documento vinculado; un justificante nunca marca una factura como pagada.

## Consecuencias

La migración `DocumentAnnexes1760000057000` añade columnas anulables, restricciones e índices, y recrea la vista de ámbito familiar. No reescribe filas existentes. Antes de aplicarla en una instancia con datos, conviene tener la copia coordinada y medir la creación de índices. La reversión elimina la relación de anexo, pero conserva todos los documentos como independientes. Las copias portables exportan las nuevas columnas de forma opcional; las copias anteriores se restauran sin anexos.

La paginación por cursor sustituye al desplazamiento solo en el modo cronológico. Los demás órdenes, Vencimientos y Organizar mantienen el comportamiento anterior. El rendimiento de `periods` y del cursor en bibliotecas muy grandes queda pendiente de medir. [Guía de Documents](../user-guide/documents.md#encontrar-un-documento-por-su-fecha) · [Catálogo documental](026-catalogo-documental.md)
