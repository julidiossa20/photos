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
- [11.1 · Modelo definitivo de la biblioteca familiar](phase-11-final-model.md)
- [Consolidación de las fases 00–11](consolidation-00-11.md)
- [Cierre técnico de Photos v1.0.0](release-1.0.0.md)
- [12 · Gestión documental](master-plan.md#fase-12--gestión-documental)
- [13 propuesta · Home](master-plan.md#fase-13-propuesta--home)
- [Posterior · Android](phase-12-android.md)
- [Posterior · Inteligencia multimedia local](phase-13-local-intelligence.md)

## Cómo retomar el trabajo

Consulta el plan maestro, el seguimiento y la ficha de la fase actual. Revisa el código relevante y usa las skills que correspondan. Las versiones objetivo son referencias de planificación. El usuario administra Git, el versionado, las publicaciones y los despliegues.

## Lista de comprobación por fase

Hasta completar la fase 11, lee los archivos pertinentes, reutiliza los componentes y servicios existentes y lleva adelante las decisiones ordinarias del alcance aprobado. Consulta al usuario ante decisiones importantes. Ejecuta pruebas focalizadas y comprueba formato, tipos y compilación al cierre. Registra las validaciones amplias y mejoras no críticas en [Correcciones diferidas](pending-fixes.md) para después de la fase 11. Resuelve de inmediato los problemas críticos de seguridad, pérdida de datos o funcionamiento.

- [ ] Revisar los requisitos, riesgos y decisiones pendientes. Presentar el diseño cuando requiera aprobación.
- [ ] Implementar el alcance aprobado junto con sus artículos de ayuda y documentación técnica.
- [ ] Validar el flujo habitual y revisar seguridad, rendimiento y accesibilidad según el cambio.
- [ ] Actualizar la ficha de fase, el seguimiento y Unreleased en el changelog. Entregar resultados y limitaciones.
- [ ] Verificar el [criterio de guía de usuario de AGENTS.md](../../AGENTS.md), incluidos los pasos y ejemplos contra la aplicación.
- [ ] Recibir la revisión independiente de ChatGPT, resolver las observaciones y esperar la aprobación del usuario.

Continúa con la siguiente fase cuando el usuario lo indique.
