# Revisión progresiva de la biblioteca

## Decisión

El catálogo guarda el estado y la revisión de cada archivo. Las transiciones comparan esa revisión bajo bloqueo, con un resultado por archivo. Las correcciones de metadatos conservan su propia revisión. Un reenvío que solicita el estado actual se considera aplicado previamente a efectos de la cola.

Cada cuenta guarda la última clave de importación y el ID abiertos desde la cola. Si el archivo desaparece, la misma clave permite continuar por el siguiente pendiente. Un índice parcial da acceso a la cola activa y la galería conserva su orden por fecha de captura.

Las categorías se calculan sobre el catálogo de la cuenta. El resumen deduplica las asociaciones por archivo, mientras que la galería usa comprobaciones indexadas por fila. El coste medido permite usar recuentos exactos bajo demanda y evita mantener contadores al escribir.

## Consecuencias

La organización conserva los bytes originales y su procedencia. El progreso se recupera con PostgreSQL junto con el volumen multimedia. La [ficha de la fase](../evolution/phase-04-organization.md#evidencias-de-implementación) registra pruebas y mediciones.
