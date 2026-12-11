# Seguimiento de Photos

## Fase actual

| Punto            | Estado                                                                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Fase             | 09 · Almacenamiento y conservación                                                                                                             |
| Versión objetivo | `v0.10.0`                                                                                                                                      |
| Desarrollo       | Uso del espacio, integridad, inventario y exportación y restauración portable. [Ficha de la fase](phase-09-storage.md)                         |
| Pruebas          | PostgreSQL, restauración sintética, interfaz, formato, tipos y compilación. [Validación focalizada](phase-09-storage.md#validación-focalizada) |
| Pendiente        | Revisión y aprobación de la fase 09. [Correcciones diferidas](pending-fixes.md)                                                                |
| Siguiente tarea  | Revisar la entrega y esperar autorización antes de iniciar la fase 10.                                                                         |

## Fases anteriores

La base funcional y el diseño se aprobaron en **v0.1.0**. Las fases **00** (consolidación técnica), **01** (navegación cronológica) y **02** (carpetas virtuales y álbumes) están completas. [Publicación de referencia v0.3.0](https://github.com/julidiossa20/photos/releases/tag/v0.3.0)

La **fase 03** (etiquetas y metadatos, objetivo `v0.4.0`) está **aprobada técnicamente**. El cierre registró 109 pruebas en Docker con PostgreSQL 18, además de formato, lint, tipos y compilación. [Evidencias de la fase 03](phase-03-tags-metadata.md#cierre-técnico)

La **fase 04** (Centro de organización) está **aprobada técnicamente** y la versión local del proyecto es `0.5.0`. La revisión del progreso y la selección masiva comprobó la concurrencia con dos sesiones HTTP y la barra en Chromium. [Evidencias de la fase 04](phase-04-organization.md#cierre-técnico)

La **fase 05** (Importaciones inteligentes y centro de ayuda, objetivo `v0.6.0`) está **aprobada para continuar**. Las validaciones y mejoras diferidas constan en el [registro único](pending-fixes.md). [Evidencias de la fase 05](phase-05-smart-imports.md#matriz-de-cierre)

La **fase 06** (Duplicados y agrupaciones, objetivo `v0.7.0`) está **aprobada para continuar**. [Validación focalizada](phase-06-duplicates.md#validación-focalizada)

La **fase 07** (Búsqueda y exploración, objetivo `v0.8.0`) está **aprobada para continuar**. [Validación focalizada](phase-07-search-explore.md#validación-focalizada)

La **fase 08** (Lugares y mapas, objetivo `v0.9.0`) está **aprobada para continuar**. [Validación focalizada](phase-08-places.md#validación-focalizada)

El [plan maestro](master-plan.md#5-plan-maestro-aprobado) conserva el orden y las versiones objetivo. El [índice de fichas](README.md#índice) enlaza el alcance y las evidencias de cada fase.
