# Consolidación técnica de Photos Web

## Bloque A

La revisión empezó en `develop` sobre `e90d365`, con un cambio local del usuario en el formulario de subida. Photos ya tenía catálogo, sesiones, almacenamiento privado y procesamiento. GitHub Actions registró un resultado satisfactorio para la revisión de `main` consultada. El flujo actual se dispara en pushes a `main` y pull requests. [Ejecución de CI](https://github.com/julidiossa20/photos/actions/runs/47242848347)

| Gravedad | Hallazgo                                                                                                                                                         | Corrección y evidencia                                                                                                                                                                                                                                  |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Alta     | El historial web dependía de `latest` e `inspecting`. Al perder el proceso, el usuario podía perder la referencia al lote aunque hubiera entradas en PostgreSQL. | Historial por propietario, bloqueo consultivo, fuente registrada y manifiesto en el volumen privado. Una instancia nueva de la API detectó un lote sin bloqueo y recuperó una carpeta íntegra. Se comprobaron cancelación, CSRF y acceso entre cuentas. |
| Alta     | El worker podía renombrar un derivado vencida la concesión. El token se verificaba al actualizar PostgreSQL después de escribir en disco.                        | Generación en temporales y comprobación del token y del plazo bajo bloqueo de fila antes de publicar. Las pruebas rechazaron una concesión vencida y un token desplazado.                                                                               |
| Media    | El catálogo transfería el cursor a través de `Date`, que perdía precisión por debajo del milisegundo.                                                            | El cursor conserva la precisión de PostgreSQL. La regresión usa dos fechas del mismo milisegundo y comprueba que la segunda página conserva el original.                                                                                                |
| Media    | La verificación de almacenamiento cubría principalmente la regeneración de JSON.                                                                                 | Inspección de solo lectura para originales, derivados, JSON y temporales. En una prueba se detectaron una alteración de SHA-256 y un JSON pendiente, y se comprobó que la inspección no los modificó.                                                   |
| Alta     | La recuperación coordinada aún carecía de un ensayo de base, volumen y acceso posterior.                                                                         | Se completó un ensayo aislado con `pg_dump`, `pg_restore`, copia del volumen, regeneración y acceso autenticado.                                                                                                                                        |

### Cambios por módulo

- **Importaciones y base** · `imports/routes.ts`, `web-jobs.ts`, `folder-upload.ts`, `takeout-import.ts`, migración `1760000011000` y su registro. El resultado histórico de una entrada se conserva aunque se retire su elemento del catálogo.
- **Almacenamiento, catálogo y procesamiento** · `storage/reconcile.ts`, `media/catalog.ts`, `media/cli.ts`, `media/snapshots.ts`, `processing/derivatives.ts` y `processing/worker.ts`.
- **Contratos** · OpenAPI, tipos de `packages/shared` y métodos del cliente Fetch existente. La respuesta `active` se conserva para el consumidor actual. Los controles visuales del historial se integrarán en el bloque B.
- **Comprobaciones** · `media.integration.test.ts`, `recovery-rehearsal.ts` y `catalog-benchmark.ts`.
- **Decisiones** · Se mantiene PostgreSQL para coordinar trabajos y el volumen privado para originales y temporales recuperables. No se añadieron dependencias, índices ni componentes visuales. Los ADR 016 y 017 recogen las decisiones.

### Restauración y rendimiento

El ensayo usó PostgreSQL 18 en el perfil `test` de Compose, una segunda base vacía y un directorio multimedia distinto dentro del entorno aislado. Se generaron un PNG, un MP4 con audio, un JSON Takeout, un álbum con dos elementos y una corrección manual de metadatos. La reimportación conservó la corrección. Tras restaurar, coincidieron el catálogo de exportación, los hashes y las membresías. Se restableció el acceso con sesión nueva, se rechazó la descarga anónima y funcionaron Range, miniatura y vista previa. [Procedimiento reproducible](backup.md#ensayo-reproducible-con-datos-sintéticos)

| Operación                                                     | Tiempo medido |
| ------------------------------------------------------------- | ------------: |
| Preparar, importar, procesar y exportar el conjunto sintético |       2,762 s |
| Copia coordinada del dump y el volumen                        |       0,802 s |
| Restaurar PostgreSQL y el volumen                             |       1,257 s |
| Verificar catálogo, archivos, acceso y regeneración           |       1,216 s |

La prueba del catálogo usó datos sintéticos en la base restaurada, una página de 50 resultados, 15 muestras por operación tras calentamiento y una búsqueda que coincidía con aproximadamente el 10 % de las filas. Los tiempos incluyen la consulta de PostgreSQL y su proyección en Node. Esta prueba no incluye red de usuario, Nginx, navegador ni decodificación masiva.

| Elementos | Catálogo mediana / p95 | Búsqueda mediana / p95 |
| --------: | ---------------------: | ---------------------: |
|       100 |         3,06 / 5,10 ms |         2,79 / 3,46 ms |
|     1.000 |         2,73 / 4,59 ms |        2,66 / 10,48 ms |
|     5.000 |         2,10 / 3,58 ms |         5,07 / 7,11 ms |
|    10.000 |         2,75 / 6,25 ms |         4,72 / 7,21 ms |

El plan de una primera página con 10.000 elementos usó `media_owner_sort_idx` y las claves de originales y trabajos. PostgreSQL informó 0,450 ms de ejecución con páginas en caché. Los datos no justificaron añadir índices. Para repetir la medición tras el ensayo, ejecuta `docker exec photos-a-recovery-fixtures npm exec -- tsx apps/api/tests/catalog-benchmark.ts`.

### Matriz de aceptación

| Criterio                                         | Resultado                                | Evidencia                                                                                                                                                                                                                     |
| ------------------------------------------------ | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Persistencia de lote, aislamiento y recuperación | Verificado en los escenarios probados    | Reinstanciación de la API, carpeta íntegra recuperada, errores por archivo y reintento por lote.                                                                                                                              |
| Originales inmutables e inspección segura        | Verificado en los escenarios probados    | Pruebas de almacenamiento, hash, JSON pendiente, volumen y truncamiento. Originales retenidos al retirar catálogo.                                                                                                            |
| Publicación con concurrencia y vencimiento       | Verificado en los escenarios probados    | Regresión del token, recuperación de concesión expirada y regeneración.                                                                                                                                                       |
| Edición de metadatos y protección de archivos    | Verificado en los escenarios probados    | Reimportación tras editar, GPS privado, sesiones, CSRF, uso de rangos y acceso entre propietarios.                                                                                                                            |
| Recuperación coordinada                          | Verificado con dos originales sintéticos | Dump, restauración en base vacía, copia separada, exportación contrastada y acceso autenticado.                                                                                                                               |
| Calidad                                          | Verificado                               | 85 pruebas en Docker con PostgreSQL, 55 rápidas, formato, lint, tipos, compilaciones y validación Compose. `npm audit` informó cero avisos para el lockfile consultado.                                                       |
| Diseño y accesibilidad visual                    | Pendiente                                | Revisión en navegador y aprobación de propuesta en el bloque B. Las pruebas DOM cubren flujos, no sirven como validación visual.                                                                                              |
| Carga multimedia y fallos prolongados            | Parcial                                  | Hay pruebas de aborto, cuota concurrente y errores de almacenamiento simulados. Falta un corte real durante transferencia o FFmpeg, una carga cercana a los límites y una restauración con biblioteca grande y medio externo. |

Los lotes web previos conservan sus filas de catálogo, pero no se reconstruye el historial que solo existía en memoria. Una carpeta interrumpida antes de terminar el manifiesto requiere volver a seleccionarla. Una carga completa fallida conserva su copia para reintentar, por lo que también consume espacio hasta resolver el lote. La versión estable depende todavía de la revisión visual y de la validación ampliada. La [evolución familiar compartida](product.md#biblioteca-familiar-compartida) permanece documentada para una etapa posterior.
