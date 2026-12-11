# ADR 024 · Autorización por carpeta principal en el catálogo familiar

## Estado

Aceptado para la fase 11.1. Sustituye el aislamiento por biblioteca y las restricciones acumulativas de la ficha histórica de la fase 11.

## Contexto

Una foto puede pertenecer a varias colecciones sin duplicar el original. La lectura de una foto compartida depende de que exista un destino autorizado. Los módulos de lectura deben aplicar el mismo criterio incluso para una URL directa, una miniatura o un conteo.

## Decisión

Mantener un único catálogo operativo. Guardar concesiones individuales de Consultar u Organizar exclusivamente para carpetas principales. Evaluar la unión de referencias publicadas en las vistas de PostgreSQL con contexto transaccional. Guardar el modo administrativo en la sesión y comprobarlo en el servidor. Mantener favoritos y ocultaciones por solicitante como preferencias personales. Una ocultación no modifica las concesiones a otra cuenta.

Las decisiones de moderación usan el bloqueo transaccional de la biblioteca. Las rutas administrativas pueden asignar referencias entre carpetas principales. Las operaciones de miembros comprueban que origen y destino compartan el árbol autorizado.

El catálogo aplica la unión de referencias en cada consulta de lectura. PostgreSQL calcula el conjunto de carpetas autorizadas desde las concesiones vigentes. Las tablas de las restricciones históricas quedan disponibles para recuperación con el rol de mantenimiento.

## Consecuencias

Los originales siguen deduplicados por SHA-256. Para conceder acceso basta modificar la carpeta principal. Las operaciones que cambian referencias requieren revisar la audiencia resultante. La transición conserva catálogos anteriores y requiere conceder explícitamente los permisos del nuevo modelo. El respaldo coordinado conserva la autorización y la moderación.

[Modelo definitivo y transición](../evolution/phase-11-final-model.md)
