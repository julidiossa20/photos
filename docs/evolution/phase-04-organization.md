# Fase 04 · Centro de organización

## Ampliación en revisión

El panel de sugerencias comparte la página con las necesidades existentes. Utiliza el catálogo, sus orígenes, los derivados y el estado de Papelera. La decisión de conservar o descartar una propuesta se registra por biblioteca y par de identificadores. [Pruebas y capturas](../evidence/memories/README.md) · [Decisión técnica](../adr/028-presentaciones-y-sugerencias.md).

**Estado** · Cierre técnico validado. **Versión objetivo** · `v0.5.0`. [Plan maestro](master-plan.md#5-plan-maestro-aprobado) · [Seguimiento](progress.md)

## Pantalla y flujo

**Organizar** se abre desde la barra lateral o desde **Más** en móvil. Debajo de **Continuar organizando** se muestra una barra con el número de archivos revisados, el total activo y el porcentaje. Una lista compacta abre las categorías directamente en Fotografías.

| Categoría             | Qué incluye                             | Qué se puede hacer                                               |
| --------------------- | --------------------------------------- | ---------------------------------------------------------------- |
| Pendientes de revisar | Fotos y vídeos en estado pendiente      | Revisar en el visor o seleccionar varios para marcarlos          |
| Sin álbum             | Archivos sin asociaciones a un álbum    | Añadirlos usando el selector existente                           |
| Sin fecha de captura  | Archivos sin fecha efectiva             | Corregir cuando se conozca el año, mes o día, o revisar y seguir |
| Sin etiquetas         | Archivos sin etiquetas de la biblioteca | Agregar etiquetas desde el mismo editor                          |
| Sin ubicación         | Archivos sin una ubicación guardada     | Añadirla cuando se conozca, o revisar y seguir                   |

Una fecha parcial válida cuenta como fecha conocida. Las categorías se pueden solapar. Los contadores abarcan todos los archivos de la biblioteca activa de la cuenta, con la misma visibilidad que Fotografías. Archivo y Papelera conservan el estado de revisión y vuelven a contabilizarse al desarchivar o restaurar. **Omitidos** y **Revisados** estarán disponibles desde el progreso, dentro de Organizar.

**Continuar organizando** abre el visor en el punto guardado de la cola. **Marcar y seguir** confirma la revisión y avanza. **Omitir por ahora** aparta el archivo de la cola y lo deja en **Omitidos**. Desde allí se puede revisar o devolver a pendientes. **Reabrir revisión**, en **Revisados**, lo devuelve a pendientes. Editar información, añadir un álbum o pasar al siguiente archivo conserva el estado de revisión. Se puede marcar como revisado un archivo sin álbum, etiquetas, ubicación o fecha.

En escritorio se conserva el panel lateral del visor y en móvil su hoja inferior. Las acciones de revisión se agrupan en el visor y en la barra de selección, con texto y foco visible. Al agotar la cola, el visor ofrece ver omitidos o volver a Organizar. Un filtro vacío indica que esa categoría ya está al día. Se aplican los tokens, temas y patrones de foco del [sistema de diseño](../design-system.md).

```text
Organizar
[Continuar organizando]
328 revisados · 74 pendientes · 9 omitidos

Pendientes de revisar                  74  ›
Sin álbum                              62  ›
Sin fecha de captura                    7  ›
Sin etiquetas                         112  ›
Sin ubicación                          34  ›

Al abrir una categoría
Organizar › Sin álbum                  [Seleccionar]
Galería actual, con filtros y navegación del visor
```

Las cantidades del esquema son ilustrativas.

## Reutilización y continuidad

| Capacidad comprobada                                                          | Uso propuesto                                                                                                                                                                                      |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LibraryPage`, `MediaGrid`, `MediaSearchForm`, `useMediaCatalog`              | La categoría y el estado de revisión van en la URL de la galería actual. Se combinan entre sí y con búsqueda, tipo, periodo y demás filtros existentes.                                            |
| `MediaViewer` y `MediaCard`                                                   | El visor conserva su navegación habitual desde categorías. La entrada **Continuar organizando** pide el siguiente pendiente al catálogo y abre el mismo visor.                                     |
| `SelectionToolbar`, `AlbumSelection`, `BulkMetadataDialog` y `MetadataEditor` | Se reutilizan selección, carpetas y destinos, etiquetas, fechas y edición. Las acciones de revisión se añaden a la barra y al visor.                                                               |
| `catalog.ts`, `search.ts`, `timeline.ts`                                      | La lista conserva la paginación por cursor y el calendario efectivo, incluidas fechas parciales. Los filtros de Organizar y el resumen compartirán sus condiciones de visibilidad y clasificación. |
| `registerOriginal` y los importadores actuales                                | Una incorporación nueva empieza pendiente. Si el mismo original ya existe en la cuenta, se conserva su estado.                                                                                     |

Se propone seleccionar por rango entre elementos cargados y por fecha o resultados completos **hasta 100 archivos** en Organizar. Se comprueba el límite con una lectura acotada del catálogo y se pide reducir el filtro si se supera. Así la misma selección sirve para añadir a álbumes, cuyo contrato admite 100 archivos por petición. El día o mes usa el calendario efectivo. Por ejemplo, «agosto de 2005» participa al seleccionar todo agosto y queda fuera al seleccionar un día.

La galería ya guarda el elemento enfocado y el desplazamiento al abrir el visor. Su recarga actual descarta las páginas cargadas, y añadir desde la barra puede cerrar la selección. Para Organizar, se propone revalidar en el catálogo solo los IDs afectados y conservar las páginas y el cursor que siguen siendo válidos. Si desaparece el elemento enfocado por dejar de cumplir el filtro, se enfoca el siguiente visible. Se conservan los fallidos para reintentar. El resumen se solicita al entrar, al volver a la pantalla tras cambios y al recuperar el foco después de otra sesión. La paginación de la galería puede continuar sin pedir recuentos.

## Modelo y API

- En `media`, guardar un estado de revisión (`pending`, `reviewed`, `deferred`), una revisión numérica propia y `reviewed_at` para el estado revisado. Los archivos actuales y nuevos empiezan pendientes. Un pendiente se puede revisar u omitir. Un omitido se puede revisar o volver a poner en cola. Un revisado se puede reabrir. Cada transición efectiva incrementa la revisión numérica y deja intacta la fecha de captura. Reabrir limpia `reviewed_at`.
- Guardar un punto de reanudación por cuenta con la clave de orden del último archivo abierto desde la cola. El orden propuesto usa la fecha de importación ya registrada y el ID como desempate estable. Los registros que carezcan de fecha de importación se ordenan al final por ID. La fecha de captura sigue gobernando la galería. Al continuar se vuelve al archivo guardado si sigue pendiente, se toma el siguiente si salió de la cola o se vuelve al principio si quedan pendientes anteriores. Guardar la clave con el punto permite continuar si se elimina el registro. En dos sesiones prevalece el último punto guardado por navegación explícita.
- Extender `GET /media` con filtros validados de estado y categoría. Proponer `GET /media/review/summary` para los recuentos, `GET /media/review/next` y `PATCH /media/review/resume` para continuar, y `POST /media/review/status` para marcar, omitir y reabrir. El mismo contrato de escritura sirve para una selección individual o de hasta 100 IDs con su revisión.
- Comprobar la revisión bajo bloqueo en el servidor. Un reenvío que pide el estado que ya tiene el archivo devuelve «sin cambios». Si el estado cambió y la revisión está obsoleta, devuelve conflicto. Un ID inexistente, ajeno o retirado del ámbito activo se informa como no disponible. Los resultados parciales indican qué filas se aplicaron y cuáles requieren revisión. Las escrituras usan los controles de sesión, CSRF y límites actuales. El usuario y la clave de reanudación se resuelven en el servidor.
- Reusar los índices de membresía por propietario y archivo para detectar medios sin álbum o etiquetas. Probar una consulta exacta por propietario para el resumen y usar las condiciones de búsqueda existentes para las páginas. Evaluar un índice parcial por propietario y clave de importación para la cola pendiente. Añadir otros índices según los planes medidos. Los datos de revisión quedan en PostgreSQL. Las acciones conservan los originales y los metadatos de procedencia.

## Aceptación y mediciones

1. Cada contador coincide con su filtro en toda la biblioteca activa, incluso con resultados paginados y archivos en varias categorías. Agregar o quitar un álbum, una etiqueta, una fecha o una ubicación actualiza las vistas afectadas.
2. Revisar, omitir y reabrir funcionan para fotos y vídeos. Un archivo revisado con datos incompletos sigue apareciendo en las categorías correspondientes. Se preserva el estado al recargar, cambiar de sesión o volver de Archivo o Papelera. Reimportar un original existente conserva la revisión.
3. Continuar recupera la posición si el archivo sigue pendiente, fue omitido o salió del catálogo. La galería conserva filtros, selección útil y un foco próximo al volver del visor o aplicar cambios. Los rangos, fechas y resultados respetan el límite y se revisan antes de la escritura.
4. Dos sesiones, un reenvío y un lote con archivos no disponibles dejan un resultado coherente por ID. Otra cuenta no puede leer ni inferir estados o recuentos ajenos. Se verifican permisos mínimos de PostgreSQL y el SHA-256 de originales sintéticos.
5. La interfaz se valida en navegador real, en escritorio y móvil, con ambos temas, teclado, foco y estados vacíos, carga, errores y resultados parciales.
6. Con 10.000 y 100.000 archivos sintéticos por cuenta, medir resumen inicial, páginas profundas, cola y actualización tras editar álbumes o metadatos. Registrar latencias, filas y búferes del plan, y memoria. Incluir un lote de 100 y comparar la galería habitual con su rendimiento previo. Revisar el coste de los recuentos y los índices candidatos antes de introducir contadores persistidos u otra infraestructura.

## Evidencias de implementación

- El catálogo devuelve los estados y categorías aplicando la visibilidad de Fotografías. El resumen reduce las asociaciones a un registro por archivo y propietario antes de contar. Los filtros paginados conservan sus búsquedas por índice. La cola pendiente usa un índice parcial por propietario, clave de importación e ID.
- En Docker con PostgreSQL 18 pasaron 111 pruebas en 12 archivos, formato y lint de Biome, tipos de TypeScript y compilación web y API. La integración cubre revisión de imágenes y vídeo, reanudación desde otra sesión, resultados parciales, conflicto, reenvío, aislamiento, fecha parcial, asociaciones múltiples, cambios de ubicación, exclusión por Archivo, reimportación sin perder el estado y SHA-256 del original. La prueba de migración comprueba actualización, reversión y permisos de `photos_app`. La prueba de rutas comprueba que **Sin álbum** abre la galería con el filtro correcto.
- En Chromium con una cuenta y dos imágenes sintéticas, se recorrió la navegación de escritorio en tema oscuro (1366 × 900) por teclado y se marcó un archivo para continuar al siguiente. En móvil con tema claro (390 × 844) se omitió un archivo, se localizó en **Omitidos**, se seleccionó y se reabrió. Se comprobaron los recuentos, el estado vacío y la ausencia de desplazamiento horizontal en móvil. La sesión de navegador se realizó con fotos sintéticas.

### Rendimiento

PostgreSQL 18 en Docker, con una cuenta sintética por tamaño y asociaciones en aproximadamente la mitad del catálogo. Los tiempos de consulta son los de `EXPLAIN (ANALYZE, BUFFERS)`. El lote se midió desde el servicio y la memoria es el incremento de RSS de Node durante la secuencia. Estas mediciones describen este entorno y distribución de datos.

| Operación                                        |  10.000 archivos |   100.000 archivos |
| ------------------------------------------------ | ---------------: | -----------------: |
| Resumen, antes / después del ajuste              | 47,42 / 15,09 ms | 620,61 / 149,37 ms |
| Búferes compartidos del resumen, antes / después |     50.447 / 540 |    704.845 / 7.931 |
| Abrir la cola sin posición, antes / después      |  11,80 / 0,13 ms |    41,09 / 0,24 ms |
| Continuar desde un archivo                       |          0,11 ms |            0,13 ms |
| Página habitual de Fotografías                   |          0,31 ms |            0,35 ms |
| Página filtrada de 100 resultados                |          1,20 ms |            1,77 ms |
| Página filtrada con cursor avanzado              |          0,46 ms |            0,60 ms |
| Marcar 100 archivos                              |          10,5 ms |            12,6 ms |
| Resumen tras editar un álbum y una ubicación     |         14,86 ms |          136,70 ms |
| Incremento de RSS de Node                        |          1,3 MiB |            1,4 MiB |

En ambos tamaños, tras aplicar el lote y editar las asociaciones, el resumen registró 100 revisados adicionales, uno menos sin álbum y uno menos sin ubicación. La página habitual conservó el índice de captura.

### Recuperación

La migración añade el estado y el punto de continuación a PostgreSQL. Se recuperan con el respaldo coordinado de PostgreSQL y el volumen multimedia. El formato portable actual carece de estos datos. Revertir la migración elimina el estado y los puntos de continuación. Antes de revertir, conserva el respaldo si necesitas recuperar el progreso. [ADR de revisión progresiva](../adr/021-revision-progresiva.md) · [Copia coordinada y restauración](../backup.md#copia-coordinada)

## Perfeccionamiento de Organizar

- **Revisar estos resultados** recorre el conjunto filtrado en orden de captura con el cursor del catálogo, incluso al pasar a otra página. Conserva el filtro al avanzar o volver y mantiene el panel del visor. Tras archivar o enviar a Papelera, el botón **Siguiente** sigue disponible. El historial de la pestaña conserva el contexto filtrado, con hasta 100 archivos recientes en el recorrido. La cola general guarda su posición en PostgreSQL.
- En el visor de revisión rápida, **R** marca y sigue, **O** omite, **F** cambia el favorito y **← / →** retroceden o avanzan. **Escape** cierra el panel o el visor. Los atajos se suspenden mientras hay un editor o diálogo abierto o se usan controles de vídeo. El contador indica decisiones de la sesión. Deshacer restaura una decisión del archivo nombrado y exige su revisión vigente.
- **Seleccionar archivos cargados** usa la página visible y las ya cargadas. **Seleccionar todos los resultados** recorre el filtro hasta reunir 1.000 identificadores, con la revisión de cada archivo. El selector de día o mes aplica el rango de captura. Las incorporaciones posteriores a la selección quedan fuera del lote. Un lote activo puede concluir al pulsar detener, y los siguientes quedan pendientes. Los cambios de revisión y las asociaciones conservan los resultados parciales. La edición de metadatos y las acciones destructivas mantienen su alcance previo. Para más de 100 archivos se ofrece una acción separada que solo agrega etiquetas.
- La galería vuelve a leer los resultados desde el inicio hasta la profundidad cargada para reconstruir el orden y el cursor tras cambios de captura o clasificación. Mantiene el catálogo previo mientras se procesa la lectura. Si falla, **Actualizar resultados** reintenta solo la lectura.
- Los selectores recuerdan hasta cuatro destinos por cuenta en memoria. Al abrirlos comprueban álbumes y etiquetas por la API existente. Si una etiqueta reciente fue renombrada y ya no se encuentra por su nombre anterior, se puede localizar con el buscador normal.

### Evidencias del perfeccionamiento

- En Chromium se usó una biblioteca sintética de 36 imágenes en dos años, con álbum y etiqueta. En escritorio (1366 × 900) se seleccionaron 32 resultados de varias páginas y, tras cambiar a agosto de 2015, se seleccionaron los 29 resultados vigentes. En tema oscuro se recorrió el visor con teclado, panel abierto y deshacer. En móvil (390 × 844) se comprobó la continuidad al archivar y mover a Papelera, además de los controles táctiles en tema claro y los 390 px de ancho útil sin desplazamiento horizontal.
- Para revisar un conjunto filtrado con el panel abierto, antes se marcaba el archivo, se navegaba al siguiente y se volvía a abrir el panel. Ahora basta un clic en **Marcar y seguir** o una pulsación de **R** por archivo. El avance reutiliza la lectura del catálogo acotada a un resultado y la carga del archivo de destino.
- El ensayo HTTP combina 35 decisiones con 35 guardados de posición dentro de un minuto. Cada ruta conserva un máximo de 60 solicitudes por cuenta y minuto. En una pestaña se serializan los guardados pendientes. Entre sesiones prevalece el último guardado procesado en PostgreSQL.
- Se ejecutaron 120 pruebas de 14 archivos en Docker con PostgreSQL 18. El caso HTTP que alcanza 500 y 1.000 archivos, comprueba los contadores, rechaza un lote superior a 100 y reenvía un lote confirmado duró 588 ms en ese entorno. La API rechazó un deshacer con revisión obsoleta. Las pruebas web cubrieron cancelación, pérdida de conexión entre lotes, orden del catálogo por fecha parcial y recuperación de la lectura.
- Las consultas de resumen y el índice de la cola general conservan la implementación ya medida con 10.000 y 100.000 archivos. El recorrido filtrado usa la consulta paginada existente. Se conservó la carga de vistas previas bajo demanda.

## Cierre técnico

- La barra relaciona los **revisados** con el total activo (**pendientes + revisados + omitidos**). Archivo y Papelera quedan fuera del total. Con una biblioteca vacía se muestra «0 de 0 archivos revisados» y 0 %. El 100 % se reserva para una biblioteca activa con todos sus archivos revisados. El porcentaje se muestra con hasta un decimal, truncado para que un archivo pendiente u omitido no se redondee a 100 %.
- **Seleccionar todos los resultados** recorre el catálogo vigente por cursor. Mientras se cargan las páginas, una incorporación o un cambio concurrente puede entrar en el recuento si aparece en una página leída. Un archivo que reaparece se cuenta una sola vez y conserva la primera revisión observada. Al mostrar el recuento queda fijado el conjunto reunido. El usuario puede ajustar esa selección manualmente. Al pulsar una acción, se envían únicamente los identificadores confirmados en lotes de hasta 100. El marcado fija también las revisiones antes del primer lote. Una incorporación posterior al recuento requiere volver a seleccionar resultados.
- La regresión automatizada simula una incorporación y un archivo que cruza el cursor durante la lectura, además de nuevas incorporaciones entre el recuento y la confirmación y entre lotes. Se comprobó el mismo flujo con dos sesiones HTTP y PostgreSQL aislado. De 102 archivos confirmados, 101 se marcaron y uno informó conflicto. Dos incorporaciones posteriores quedaron pendientes.
- Chromium mostró 3 de 6 revisados (50 %) con dos pendientes y uno omitido, excluyendo un archivo archivado y otro en Papelera. Se comprobó en escritorio claro de 1440 × 900 y móvil oscuro de 390 × 844. La biblioteca vacía mostró 0 % y la completamente revisada 100 %, ambas con **Continuar organizando** desactivado.
