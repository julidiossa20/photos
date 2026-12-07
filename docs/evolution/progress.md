# Seguimiento de Photos

## Fase actual

| Punto            | Estado                                                                                                                                               |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fase             | 03 · Etiquetas y metadatos                                                                                                                           |
| Versión objetivo | `v0.4.0`                                                                                                                                             |
| Desarrollo       | Implementado. Pendiente de revisión independiente y aprobación.                                                                                      |
| Completado       | Etiquetas privadas, fechas de captura de precisión parcial, historial y edición individual y masiva.                                                 |
| Pendiente        | Revisión independiente y verificación visual en navegador móvil.                                                                                     |
| Pruebas          | Formato, lint, TypeScript, compilación y 101 pruebas en Docker con PostgreSQL 18. [Evidencias](phase-03-tags-metadata.md#validación-y-recuperación). |
| Observaciones    | Las etiquetas y el historial se recuperan con la copia coordinada. Su exportación portable se aborda en la fase 09.                                  |
| Bloqueos         | Ninguno para la revisión local.                                                                                                                      |
| Siguiente tarea  | Revisar la fase 03 y corregir las observaciones antes de pedir su aprobación.                                                                        |

## Fases anteriores

La base funcional y el diseño se aprobaron en **v0.1.0**. Las fases **00** (consolidación técnica), **01** (navegación cronológica) y **02** (carpetas virtuales y álbumes) están completas. La última publicación de referencia es [v0.3.0](https://github.com/julidiossa20/photos/releases/tag/v0.3.0).

El [plan maestro](master-plan.md#5-plan-maestro-aprobado) conserva el orden y las versiones objetivo. El [índice de fichas](README.md#índice) enlaza el alcance y las evidencias de cada fase.
