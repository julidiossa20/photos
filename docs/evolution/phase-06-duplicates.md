# Fase 06 · Duplicados y agrupaciones

## Alcance

Versión objetivo `v0.7.0`. La deduplicación exacta conserva el SHA-256 por propietario. El visor usa la huella visual local de las fotos procesadas y muestra hasta 20 coincidencias por foto. Una diferencia de captura de hasta tres segundos indica una posible ráfaga. Una huella casi idéntica con dimensiones distintas indica una posible versión.

**Fotografías → Información → Similitudes y grupos → Comparar → Guardar grupo.**

La comparación muestra imágenes, resolución, tamaño, formato, fecha y cámara. La persona confirma las integrantes, el tipo de grupo y la foto representativa. Los grupos guardados se abren desde **Organizar**. Cada foto puede pertenecer a un grupo y deshacerlo conserva todos los archivos. [Guía paso a paso](../user-guide/organize.md#comparar-y-agrupar-fotos).

La migración añade tablas de grupos y miembros con claves foráneas por propietario. Las operaciones de agrupación escriben únicamente en esas tablas.

## Validación focalizada

- PostgreSQL 18 aislado y Supertest. Pasó la prueba de similitud, sugerencias de ráfaga y versión, guardado concurrente, cambio de representante, aislamiento, protección CSRF y conservación de los bytes originales tras deshacer el grupo.
- Interfaz con Vitest y jsdom. Pasó la comparación lado a lado y la confirmación del tipo de grupo y la foto representativa.
- Biome en los archivos de código afectados, `npm run typecheck` y `npm run build` completados. El aviso de tamaño de Vite sigue registrado en F05-004.

## Seguimiento

La [tabla de progreso](progress.md) registra la revisión y aprobación. Las comprobaciones ampliadas figuran en [Correcciones diferidas](pending-fixes.md).
