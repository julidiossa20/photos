# Fase 00 · Consolidación técnica

## Objetivo y alcance

Validar el catálogo y su almacenamiento, la recuperación de importaciones, el procesamiento persistente, la autorización, la restauración y las pantallas necesarias para operar la biblioteca. La base visual está aprobada. Esta revisión mantiene fuera de alcance la cronología avanzada, la biblioteca familiar compartida, la importación inteligente y los cambios al servidor privado.

## Punto de partida

- Rama de trabajo `develop` en `f6939f7`, sincronizada con GitHub al comenzar y con el directorio limpio. `origin/main` estaba en `420de4f`. La rama local `main` quedó en `160cf4a` y se consultó su referencia remota actualizada.
- [CI de main](https://github.com/julidiossa20/photos/actions/runs/47430900629) y [CI de develop en el pull request](https://github.com/julidiossa20/photos/actions/runs/47430652654) pasaron para esas revisiones. El flujo ejecuta la integración con PostgreSQL 18, FFmpeg y ExifTool. Las comprobaciones de esta fase se ejecutaron localmente.
- Última publicación comprobada [v0.1.0, prepublicación](https://github.com/julidiossa20/photos/releases/tag/v0.1.0), etiquetada en `420de4f`. Los manifiestos conservan 0.1.0.
- Se revisaron las reglas y skills del repositorio, la [arquitectura](../architecture.md), los [ADR](../adr/), el [roadmap histórico](../roadmap.md) y el [sistema de diseño](../design-system.md). El [informe de estabilidad anterior](../stability.md) conserva las evidencias del trabajo reutilizado.

## Diagnóstico y aceptación

| Área                                   | Estado                                                        | Comprobación o límite                                                                                                                                                                                                                  |
| -------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seguridad y autorización               | Implementado y verificado                                     | Integración de sesiones, rol ADMIN único, CSRF, límites de autenticación, accesos cruzados al catálogo, originales e importaciones. Se verificó el aislamiento de los estados en el resumen de la biblioteca.                          |
| Catálogo y originales                  | Implementado y verificado                                     | Se volvieron a comprobar los hashes, la deduplicación concurrente, la paginación precisa, la entrega por rangos y la detección de alteraciones y JSON pendientes.                                                                      |
| Importación recuperable                | Implementado y verificado en los escenarios ensayados         | Una nueva instancia detecta el trabajo interrumpido. El reintento conserva el progreso confirmado y la interfaz comunica cuándo hay que volver a seleccionar las fuentes.                                                              |
| Procesamiento                          | Implementado y verificado en los escenarios ensayados         | Concesiones vencidas, regeneración de derivados, orientación y original intacto. Un apagado real durante FFmpeg sigue sin verificarse.                                                                                                 |
| Copia y restauración                   | Implementado y verificado con muestra sintética               | Se restauraron PostgreSQL y el volumen por separado. Quedan fuera del ensayo un respaldo en otro disco, un corte de energía y una biblioteca familiar grande.                                                                          |
| Galería, visor y pantallas secundarias | Diseño aprobado. Consolidación verificada con alcance acotado | Evidencia previa de galería, visor y álbumes. Nueva verificación visual de recuperación en escritorio, tablet y móvil. Otros motores, lector de pantalla y dispositivos físicos siguen pendientes.                                     |
| Operación sostenida a escala           | Parcial                                                       | Medición reproducible de la primera página y la búsqueda hasta 10.000 filas. Red, navegador, transferencias largas y catálogos de 50.000–100.000 elementos quedan para las fases de cronología y validación integral según su alcance. |

## Cambios realizados

- Importaciones muestra el estado, el progreso y los errores del último lote. Se pueden usar **Reintentar importación** y **Cancelar importación** desde la pantalla existente, con los contratos Fetch y mecanismos de autorización que ya tenía la API. El historial detallado por archivo queda para [Importaciones inteligentes](phase-05-smart-imports.md).
- El estado de una importación web se calcula con la misma comprobación del bloqueo PostgreSQL en el catálogo de importaciones y en el resumen de biblioteca. Una fila persistida como activa se presenta como interrumpida cuando ha perdido su conexión de trabajo. Los trabajos de la CLI conservan su propio estado y los conteos de archivo se limitan al propietario.
- Se separaron visualmente los bloques de administración con los tokens del sistema de diseño. Se conservó la región accesible de búsqueda mediante un formulario compatible con WebView.
- Se registró el [plan maestro](master-plan.md), el [progreso](progress.md), la [especificación de la fase 01](phase-01-timeline.md), el [versionado](../versioning.md) y el [changelog](../../CHANGELOG.md). Las reglas de continuidad quedaron en `AGENTS.md`.

El cambio reutiliza las capas y los contratos existentes. Amplía el estado del resumen con `interrupted`. No requiere una migración, un ADR nuevo ni dependencias. Se probaron las migraciones existentes contra bases PostgreSQL de prueba nuevas.

## Evidencias y validación

- 88 pruebas de web, API y cliente, con PostgreSQL dedicado y herramientas multimedia, mediante `docker compose -p photos-phase00-final --profile test run -T --build --rm tools npm test`. La regresión web verifica reintento y cancelación. La de integración comprueba el estado interrumpido en ambas vistas, la recuperación y el aislamiento entre cuentas.
- Calidad local con Biome, TypeScript y compilación de web y API. `npm audit --audit-level=low` informó cero avisos para el lockfile consultado.
- Capturas reales con Edge 158 y cuenta sintética en un Compose local aislado. Se sembró una fila de prueba sin proceso de importación asociado. Al pulsar reintentar sin fuente completa, la API devolvió la instrucción para volver a seleccionar la carpeta. Se comprobó que la página no desbordaba horizontalmente a 1440 × 900, 768 × 1024 y 390 × 844.

| Captura                                        | Evidencia                                                                                                                                                                              |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Escritorio claro, 1440 × 900                   | [Importación interrumpida](../evidence/consolidation/recuperacion-escritorio-claro.png)                                                                                                |
| Tablet oscuro, 768 × 1024                      | [Importación interrumpida](../evidence/consolidation/recuperacion-tablet-oscuro.png)                                                                                                   |
| Móvil oscuro, 390 × 844                        | [Acción de reintento](../evidence/consolidation/recuperacion-movil-oscuro.png) y [respuesta con fuente incompleta](../evidence/consolidation/recuperacion-movil-origen-incompleto.png) |
| Galería, álbumes, navegación y visor aprobados | [Evidencia visual de referencia](../design-system.md#evidencia-del-prototipo)                                                                                                          |

### Restauración reproducida

Se siguió el [ensayo documentado](../backup.md#ensayo-reproducible-con-datos-sintéticos) con PostgreSQL 18 y un PNG, un MP4, sus metadatos y un álbum sintéticos. Se verificaron los hashes, los manifiestos, el catálogo, las membresías, el acceso autenticado y la regeneración de derivados.

| Operación                                                                               |  Tiempo |
| --------------------------------------------------------------------------------------- | ------: |
| Preparar, importar, procesar y exportar según el cronómetro del ensayo                  | 2,416 s |
| Copia de volumen y dump, incluidas las invocaciones Docker                              | 0,441 s |
| Crear base vacía, restaurar dump y restaurar volumen, incluidas las invocaciones Docker | 0,738 s |
| Verificar catálogo, archivos, acceso y derivados según el cronómetro del ensayo         | 0,805 s |

### Rendimiento del catálogo existente

Portátil Intel Core i7-1355U de 12 hilos, Docker Desktop Linux con 6 CPU y aproximadamente 3,8 GiB de RAM visibles y PostgreSQL 18. El [script existente](../../apps/api/tests/catalog-benchmark.ts) midió 15 muestras por operación tras calentamiento, páginas de 50 elementos y una búsqueda con aproximadamente 10 % de coincidencias. Se usaron dos originales reales sintéticos y filas adicionales de base de datos. Una primera página de 10.000 registros utilizó `media_owner_sort_idx`, con 0,402 ms de ejecución SQL y páginas en caché. Los valores incluyen consulta y proyección Node.

| Elementos | Listado mediana / p95 | Búsqueda mediana / p95 |
| --------: | --------------------: | ---------------------: |
|       100 |        2,89 / 5,60 ms |         2,39 / 3,78 ms |
|     1.000 |        2,18 / 6,56 ms |        2,87 / 10,74 ms |
|     5.000 |        2,21 / 3,44 ms |         3,66 / 4,75 ms |
|    10.000 |        1,82 / 2,93 ms |         3,62 / 4,29 ms |

## Pendientes y cierre

- Impacto alto para uso familiar real. Validar respaldo externo y restauración representativa de una biblioteca de producción, además de recuperación ante corte durante escrituras. Se registra para [almacenamiento](phase-09-storage.md) y [validación integral](phase-10-web-validation.md).
- Impacto medio. Probar importaciones y procesamiento prolongados, límites cercanos a transferencia real y comprobaciones de accesibilidad con más motores, dispositivo físico y lector de pantalla.
- Estado **Pendiente de aprobación**. Se propone cerrar la consolidación como base de desarrollo con los límites anteriores. La fase 01 queda documentada y requiere la aprobación del usuario. Aún no hay commit de integración ni versión para esta fase.
