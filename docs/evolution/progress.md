# Seguimiento de Photos

## Fase actual

| Punto            | Estado                                                                                                                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fase             | 03 · Etiquetas y metadatos                                                                                                                                                              |
| Versión objetivo | `v0.4.0`                                                                                                                                                                                |
| Desarrollo       | Cierre técnico validado.                                                                                                                                                                |
| Completado       | Etiquetas privadas, fechas de captura de precisión parcial, historial y edición individual y masiva.                                                                                    |
| Pendiente        | Aprobación del usuario.                                                                                                                                                                 |
| Pruebas          | 109 pruebas en Docker con PostgreSQL 18, formato, lint, tipos y compilación. [Evidencias](phase-03-tags-metadata.md#cierre-técnico).                                                    |
| Observaciones    | El borrado de 100.000 asociaciones ocupó la biblioteca para otras escrituras de etiquetas durante unos 8,4 s. La exportación portable de etiquetas e historial se aborda en la fase 09. |
| Bloqueos         | Ninguno para la revisión local.                                                                                                                                                         |
| Siguiente tarea  | Aprobar el cierre de la fase 03.                                                                                                                                                        |

## Fases anteriores

La base funcional y el diseño se aprobaron en **v0.1.0**. Las fases **00** (consolidación técnica), **01** (navegación cronológica) y **02** (carpetas virtuales y álbumes) están completas. La última publicación de referencia es [v0.3.0](https://github.com/julidiossa20/photos/releases/tag/v0.3.0).

El [plan maestro](master-plan.md#5-plan-maestro-aprobado) conserva el orden y las versiones objetivo. El [índice de fichas](README.md#índice) enlaza el alcance y las evidencias de cada fase.
