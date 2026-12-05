# Evolución de Photos

Este directorio recoge los requisitos, decisiones y evidencias de la evolución funcional de Photos. El [plan maestro](master-plan.md) contiene el alcance acordado y el [seguimiento](progress.md) distingue el estado real de cada fase. El [roadmap histórico](../roadmap.md) conserva el trabajo de la biblioteca original.

## Índice

- [00 · Consolidación técnica](phase-00-consolidation.md)
- [01 · Navegación cronológica avanzada](phase-01-timeline.md)
- [02 · Carpetas virtuales y álbumes](phase-02-folders-albums.md)
- [03 · Etiquetas y metadatos](phase-03-tags-metadata.md)
- [04 · Centro de organización](phase-04-organization.md)
- [05 · Importaciones inteligentes](phase-05-smart-imports.md)
- [06 · Duplicados y agrupaciones](phase-06-duplicates.md)
- [07 · Búsqueda y exploración](phase-07-search-explore.md)
- [08 · Lugares y mapas](phase-08-places.md)
- [09 · Almacenamiento y conservación](phase-09-storage.md)
- [10 · Validación integral y versión estable web](phase-10-web-validation.md)
- [11 · Biblioteca familiar compartida](phase-11-family-library.md)
- [12 · Android](phase-12-android.md)
- [13 · Inteligencia multimedia local](phase-13-local-intelligence.md)

## Cómo retomar el trabajo

1. Revisa el plan maestro, el progreso y la especificación de la fase activa. Contrasta los requisitos con el código, las pruebas y los ADR.
2. Actualiza la especificación con alcance, riesgos, diseño y aceptación. Implementa únicamente el trabajo autorizado para esa fase.
3. Ejecuta las comprobaciones pertinentes y vincula las evidencias. Registra pruebas, limitaciones, decisiones, migraciones y problemas pendientes.
4. Actualiza el progreso y la sección Unreleased del changelog. Presenta el resultado para aprobación y detente.
5. Registra una aprobación, un commit de integración o una versión solo cuando existan. La siguiente fase requiere autorización. Consulta la [política de versionado](../versioning.md) para integrar y publicar.
