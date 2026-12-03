# Catálogo multimedia por propietario

**Estado** — Implementado en la fase 3.

## Decisión

Usar la cuenta como biblioteca durante las primeras fases. PostgreSQL relaciona el original, el elemento lógico y cada aparición de origen. La unicidad por propietario y SHA-256 evita duplicados concurrentes. Las claves foráneas compuestas preservan la propiedad entre tablas.

Mantener el primer registro normalizado como metadato operativo y conservar cada fuente por separado. El acceso HTTP pertenece a la cuenta actual. El listado usa como cursor la fecha de orden y el identificador de la fila. La API entrega los bytes de un original mediante GET, HEAD y rangos simples.

## Recuperación

Publicar primero los bytes inmutables. Confirmar después el catálogo y su indicador de sincronización en una transacción. Escribir el JSON derivado mediante un temporal y sustituirlo de forma atómica mientras se bloquea la fila. Si la actualización falla, el indicador queda pendiente y la exportación se puede reintentar. PostgreSQL conserva la versión operativa.

Conservar los originales que queden sin referencia después de un fallo hasta que exista una política de limpieza. La [documentación de PostgreSQL](../database.md#catálogo-multimedia) describe las comprobaciones y la operación manual.

La administración añade favoritos y una papelera lógica al catálogo. La edición guarda los valores operativos con procedencia de usuario y conserva los candidatos de importación. La confirmación explícita de un elemento en papelera permite eliminar su registro y relaciones del catálogo. Se conserva el historial de importación y los archivos del volumen permanecen disponibles para reconciliación. La limpieza física requiere su propia política de referencias y respaldo.
