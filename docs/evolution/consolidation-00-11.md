# Consolidación de las fases 00–11

La [auditoría web posterior](web-audit-00-11.md) recoge los hallazgos, las pruebas aisladas y la preparación técnica para la próxima revisión.

## Regresiones y modelo vigente

PostgreSQL 18 devolvió SQLSTATE `42803` al agrupar Etiquetas y Similitudes sobre `family_scope`. Las claves primarias de las tablas base no permiten omitir columnas seleccionadas al agrupar una vista. Se corrigieron los listados, el detalle de grupo y la confirmación de borrado de etiquetas. La auditoría registra la cuenta que retira la etiqueta.

El listado histórico de cuentas requiere la cuenta principal y el modo Administrador. La activación inicial también habilita una cuenta pendiente que ya tenga el correo reservado. Las pruebas aíslan cada caso en una base sintética, usan sesiones con modo explícito y mantienen cobertura de los catálogos históricos en pruebas de migración y recuperación.

La migración `1760000025000` retira funciones y privilegios del control acumulativo. Conserva sus tablas como datos históricos. La migración `1760000026000` calcula las carpetas autorizadas y reúne las referencias directas y las de álbumes manuales en la vista. Mantiene el filtrado por ocultación personal, permisos de carpeta y modo efectivo. El catálogo conserva los favoritos históricos que se puedan atribuir sin sustituir el estado de una foto existente. La restauración portable conserva el identificador original de quien editó los metadatos.

## Medición representativa

Con PostgreSQL 18 aislado se ejecutó `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)` sobre 1.000 filas sintéticas, 750 con referencias autorizadas, 1.000 asociaciones a una etiqueta y huellas perceptuales generadas. Se registró una ejecución por consulta. Las consultas SQL son representativas del filtro y de la agrupación, y las cifras corresponden al tiempo de ejecución del servidor.

| Consulta                            |     Antes, ms | Después, ms |
| ----------------------------------- | ------------: | ----------: |
| Cronología, primera página          |         395,2 |         2,0 |
| Búsqueda autorizada                 |         339,1 |         3,3 |
| Conteo de etiqueta                  | Más de 20.000 |       670,8 |
| Agrupación por lugar                |             — |         2,4 |
| Similitudes por distancia de huella |             — |       455,6 |

Vite separa las rutas de Visor, Etiquetas e Importaciones. La entrada web pasó de 551,31 kB minificados y 166,92 kB comprimidos a 498,90 kB y 152,60 kB respectivamente. El inventario de dependencias de ejecución de `npm audit --omit=dev` devolvió cero avisos. Se mantienen los requisitos de hardware y los límites del servidor.

## Validación funcional y recuperación

Pasaron 97 pruebas de API en el perfil `test` de Compose y 96 pruebas en `npm run test:quick`. También pasaron formato, lint, tipos y compilación. Se verificaron peticiones HTTP con el rol efectivo `photos_app` y las concesiones publicadas.

Chromium verificó el tema oscuro en escritorio y el claro en móvil. El recorrido cubrió cambio de modo, selector de usuarios, permisos, aportaciones y solicitudes, carpetas, creación de álbum, Etiquetas, Organizar, Similitudes, Lugares, Importaciones, Almacenamiento y ayuda. Un vídeo de prueba llegó al visor en modo Administrador y se reprodujo como derivado en la sesión de miembro.

El ensayo coordinado pausó una API sintética, copió su volumen y restauró un `pg_dump` en otra base aislada. Conservó cuentas, concesiones, una aportación pendiente y una solicitud que seguía ocultando el original al solicitante. Se comprobaron los dos originales restaurados por tamaño y SHA-256, además del acceso mediante sesiones nuevas. El ensayo cubre una restauración lógica y los bytes del volumen en un entorno de prueba. La pérdida de energía requiere un ensayo físico separado.

El [registro de correcciones](pending-fixes.md) reúne la trazabilidad y los límites de las mediciones. La actualización del esquema conserva los datos y puede aplicarse sin reiniciarlos.

## Pulido web posterior a be3cc55

El asistente de importación ofrece un origen cada vez y abre informes mediante un enlace directo. El Centro de control enlaza las tareas por URL. El visor mantiene la pestaña durante la navegación y cancela las solicitudes de la foto anterior. La actividad reúne únicamente información registrada. Las vistas previas familiares se sirven desde rutas específicas de aportación o solicitud.

El hook anterior comprobaba formato y lint sobre el índice, y ejecutaba TypeScript y las pruebas sobre el directorio de trabajo. El hook nuevo usa exclusivamente una copia del índice. En un repositorio temporal de Git for Windows bloqueó fallos de formato, lint, tipos, pruebas, instalación y terminación anómala. También permitió una preparación válida con cambios ajenos en el directorio de trabajo y una eliminación.

Chromium recorrió la biblioteca con datos sintéticos en modo Administrador, Mi perfil y miembro. Se comprobó el tema oscuro en escritorio y el claro en móvil. El recorrido incluyó los tres orígenes hasta el informe final, las pestañas bajo demanda, los destinos de permisos y los diálogos de moderación. La cabecera administrativa quedó sin desbordamiento en 320 y 390 píxeles. [Importaciones](../evidence/phase-11/pulido-importaciones.png) · [Permisos](../evidence/phase-11/pulido-permisos.png) · [Visor](../evidence/phase-11/pulido-visor.png) · [Eliminación en móvil](../evidence/phase-11/pulido-eliminacion-movil.png)

La suite focalizada de autenticación, familia y catálogo pasó 54 pruebas con PostgreSQL 18. El caso familiar usa las concesiones publicadas de `photos_app` y comprueba el rechazo de una contraseña corta en la promoción, la revocación de una vista previa y la autorización de las pestañas. La restauración portable recuperó tanto el historial previo de metadatos como el evento de agrupación añadido en este pulido.

Los criterios que requieren seguimiento se mantienen en el [registro único](pending-fixes.md). La planificación vigente organiza los trabajos posteriores a v1.0.0. [Plan maestro](master-plan.md#5-plan-maestro-aprobado)

## Lugares y calidad posterior a 4ecfe6d

MapLibre consulta el catálogo por región. Las teselas externas y la resolución de direcciones tienen autorizaciones separadas. La actualización reutiliza las referencias familiares, las sesiones y el historial multimedia. Las migraciones añaden tablas auxiliares para ubicación y autenticación.

El pre-commit conserva la copia del índice. Ahora trata los diagnósticos informativos de Biome como fallos, invoca npm sin `shell: true` y muestra el detalle cuando falla una comprobación. Vitest verifica los avisos inesperados de React. Las pruebas esperan las operaciones asincrónicas y el visor usa claves distintas para las referencias y el selector de álbumes.

Pasaron 97 pruebas rápidas y 55 de integración con PostgreSQL 18. El repositorio temporal de Git for Windows permitió preparar cambios válidos y bloqueó formato, lint informativo, tipos, pruebas y lockfile inválido. Se ejecutó con las deprecaciones de Node tratadas como errores.

La [ficha de Lugares](phase-08-places.md) y el [registro de pendientes](pending-fixes.md) reúnen la cobertura y las verificaciones restantes.

## Puesta en funcionamiento de Lugares

Los registros de PostgreSQL 18 de la instalación mostraron `42703` al guardar la configuración. La primera migración de mapas ya figuraba aplicada y la tabla carecía de `automatic_since`. El SQL original preparó correctamente todos sus parámetros con el esquema completo. La migración `1760000029000` incorpora la columna ausente si hace falta y conserva las preferencias existentes. La API sigue verificando modo Administrador y consentimiento independiente. [Validación y capturas](phase-08-places.md#puesta-en-funcionamiento)

## Auditoría GPS

Se corrigió la prioridad entre los candidatos de ubicación, la reutilización de respuestas del visor con igual revisión y la representación de grupos de recuerdos. Los nombres se vinculan al GPS efectivo exacto. La revisión de biblioteca es paginada y los cambios históricos deterministas requieren simular y confirmar cada lote. El catálogo del propietario queda pendiente de un diagnóstico autorizado. [Fase 08](phase-08-places.md#integridad-de-coordenadas-gps)

## Consolidación final

Las fases 00–11 quedan funcionalmente completas en web y presentadas para revisión independiente. El mapa muestra miniaturas tanto en grupos como en puntos individuales. Se conserva el GPS exacto validado y se distingue la posición aproximada de una agrupación. Cambiar de tema conserva la instancia de MapLibre, la posición y el zoom. Las teselas aportan las etiquetas en español cuando están disponibles y el nombre local en el resto. [Evidencias cartográficas](phase-08-places.md#consolidación-final)

Se corrigió la confirmación del registro pendiente y se agruparon los controles de vista de Álbumes en móvil. El visor descarta respuestas obsoletas. Retirar un álbum registra el destino y el actor en el historial de los recuerdos afectados. Se comprobó el recorrido en Chromium de escritorio y móvil con Administrador, Mi perfil y familiar. Cubrió registro e inicio de sesión, fotografías, álbumes, búsqueda, visor, organización, etiquetas, lugares, favoritos, archivo, papelera, importaciones, almacenamiento, Centro de control, aportaciones y solicitudes, perfil y ayuda. Los recorridos de teclado y el árbol de accesibilidad verificaron la selección de grupos, la navegación por pestañas y nombres accesibles.

Pasaron formato, lint, tipos, compilación y 107 pruebas rápidas. Dos pruebas focalizadas en PostgreSQL 18 verificaron coordenadas coincidentes, permisos de miniaturas, límites, referencias, historial y conservación del original. Se reutilizaron las pruebas de EXIF, vídeo, Takeout, migraciones y restauración portable. El pre-commit conserva su comportamiento y se reutilizó la evidencia del repositorio temporal. [Comprobar el cliente Git](../development.md#calidad-automática)

Cargar Organizar a demanda redujo la entrada web de 504,29 kB a unos 499 kB minificados. El visor y el mapa conservan la carga diferida. Queda medir el primer uso del mapa en equipos modestos. El cierre funcional está sujeto a aprobación y la estabilidad de producción requiere completar las comprobaciones del entorno real. [Pendientes](pending-fixes.md#pendientes-para-después-de-la-consolidación-web)
