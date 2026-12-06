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

## Lista de comprobación por fase

- [ ] Consultar plan, seguimiento y estado real de GitHub. Revisar requisitos y dependencias.
- [ ] Presentar la propuesta funcional y técnica. Obtener aprobación del diseño cuando corresponda.
- [ ] Implementar en `develop`. Ejecutar pruebas unitarias y de integración.
- [ ] Validar funcionamiento real y diseño responsive. Revisar seguridad, rendimiento y accesibilidad.
- [ ] Actualizar documentación, registrar evidencias y presentar el informe.
- [ ] Realizar revisión independiente con ChatGPT, resolver observaciones y obtener la aprobación final del usuario.
- [ ] Con autorización, preparar la versión, actualizar manifiestos, lockfile, changelog y seguimiento, y crear el commit de preparación.
- [ ] Sincronizar las ramas sin perder cambios, crear el pull request hacia `main` con autorización y superar su CI.
- [ ] Obtener autorización de merge, integrar y superar CI del SHA integrado.
- [ ] Confirmar el tag automático en el SHA validado. Informar al usuario que puede crear la Release.
- [ ] Confirmar la Release manual, actualizar el seguimiento y el checklist maestro, sincronizar `develop` con autorización y cerrar la fase.

El despliegue de producción se autoriza y registra por separado. La fase siguiente comienza después del cierre, salvo autorización expresa para adelantarla.

## Coordinación

Codex implementa, prueba, documenta, reúne evidencias y prepara las versiones autorizadas. ChatGPT realiza la revisión independiente de arquitectura, seguridad, mantenibilidad, funcionamiento y experiencia, y recomienda aprobar o corregir. Ambos consultan el plan, el seguimiento y GitHub antes de continuar. El usuario aprueba las decisiones, el cierre y la integración, publica las Releases y autoriza los despliegues.

Al cerrar cualquier tarea, el informe indica última Release, fase, objetivo, estado, rama, SHA revisado, tag y siguiente acción. Resume los cambios, las pruebas y evidencias, las decisiones, los pendientes, los riesgos y las autorizaciones necesarias. Incluye el checklist maestro y el avance de la fase actual. La conclusión debe indicar la transición pendiente, desde continuar desarrollo o resolver observaciones hasta aprobar, preparar, integrar, validar CI, publicar la Release o cerrar la fase.
