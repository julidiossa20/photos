# Fase 07 · Búsqueda y exploración

## Alcance

Versión objetivo `v0.8.0`. La búsqueda usa el índice de texto y los filtros de PostgreSQL. Las categorías rápidas y los filtros avanzados comparten la galería y la paginación existentes.

**Buscar → Más filtros → Buscar → Guardar como álbum inteligente.**

Las reglas se guardan en los álbumes del propietario. El contenido se calcula al abrir el álbum, con los mismos filtros de la galería y sobre la biblioteca activa. Las referencias a etiquetas o álbumes manuales se validan al guardar. [Búsqueda combinada](../user-guide/library.md#combinar-filtros) · [Álbumes inteligentes](../user-guide/albums.md#guardar-un-álbum-inteligente).

## Validación focalizada

- Dos casos con PostgreSQL 18 y Supertest comprobaron texto y filtros combinados, paginación, reglas persistentes con coincidencias dinámicas, CSRF y aislamiento entre propietarios.
- Dos casos con Vitest y jsdom comprobaron el envío de filtros combinados y el guardado de una búsqueda como álbum inteligente.
- Biome, `npm run typecheck` y `npm run build` completados. El aviso de tamaño del paquete de Vite sigue registrado en F05-004.

## Seguimiento

La [tabla de progreso](progress.md) registra la revisión y aprobación. Las verificaciones ampliadas figuran en [Correcciones diferidas](pending-fixes.md).
