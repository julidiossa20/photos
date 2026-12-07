# Fase 03 · Etiquetas y metadatos

## Alcance

**Estado** · Cierre técnico validado, pendiente de aprobación del usuario. Versión objetivo `v0.4.0`. [Plan maestro](master-plan.md#5-plan-maestro-aprobado) · [Seguimiento](progress.md)

## Punto de partida

- El visor ya ofrece **Editar información** y un panel de datos con procedencia y conflictos. El API edita título, descripción, instante de captura y ubicación bajo bloqueo de la fila. Conserva los candidatos de origen de fecha, descripción y ubicación y marca la copia JSON del catálogo para su sincronización.
- La galería ya tiene selección explícita, barra de acciones, diálogos accesibles, navegación por año y mes y paginación por cursor. La cronología usa la fecha local cuando existe, mientras que el filtro actual exige un instante y compara en UTC. El diseño unifica los filtros sobre el mismo calendario efectivo que usa la cronología.
- El catálogo diferencia el original multimedia, sus fuentes y la copia JSON editable. Las etiquetas privadas extraídas al importar describen el origen. Las etiquetas reutilizables representan organización del usuario y tendrán un modelo propio.

## Modelo propuesto

### Etiquetas

Dos tablas de PostgreSQL, `media_tags` y `media_tag_memberships`. La primera contiene identificador, propietario, nombre, clave normalizada y fechas de creación y modificación. La segunda asocia cada etiqueta con un medio, con unicidad e índices en ambos sentidos. Las claves foráneas compuestas por propietario e identificador impiden referencias cruzadas entre bibliotecas.

El nombre mostrado conserva la escritura del usuario. La clave normalizada aplica NFC, recorte, compactación de espacios y minúsculas. Se propone un máximo de 80 caracteres y unicidad por propietario. Renombrar una etiqueta mantiene sus asociaciones. Eliminarla requiere confirmación con el recuento de medios asociados y retira sus vínculos. La gestión, el autocompletado y el filtrado por etiquetas se acotan al propietario y tienen paginación. Los filtros combinados avanzados siguen en la fase 07.

`/media/tags` permite crear, buscar, renombrar y eliminar etiquetas. `PATCH /media/:id` edita la fecha efectiva y las etiquetas. `/media/metadata/review` consulta las revisiones y `/media/metadata/batch` aplica los cambios confirmados con las mismas reglas de edición individual. Los contratos están en OpenAPI.

### Fecha efectiva y metadatos de origen

El contrato compartido añade una fecha efectiva discriminada por precisión. Los valores parciales se representan como texto de calendario validado. El instante existente es una variante separada. La API expone la procedencia junto a la fecha. La fecha escalar anterior sigue disponible para consumidores existentes cuando hay un instante; para correcciones parciales el cliente actualizado usa la nueva representación.

| Precisión          | Valor persistido propuesto                                | Presentación            |
| ------------------ | --------------------------------------------------------- | ----------------------- |
| Año                | `1998`                                                    | 1998                    |
| Mes                | `2005-08`                                                 | agosto de 2005          |
| Día                | `2005-08-15`                                              | 15 de agosto de 2005    |
| Instante existente | Instante y hora local o zona solo si constan en la fuente | La precisión disponible |
| Desconocida        | Sin fecha efectiva                                        | Fecha desconocida       |

Las correcciones de fecha parcial se guardan en la capa editable del metadato JSON con procedencia de usuario. Para filas antiguas, el valor efectivo sigue derivándose de la fecha disponible. Se conservan las fuentes, los candidatos existentes y las correcciones anteriores en la trazabilidad. **Fecha original** vuelve a aplicar la prioridad de las fuentes importadas. **Quitar** deja la fecha efectiva como desconocida y conserva los datos de procedencia.

Se propone una tabla de historial privada y de solo anexado desde la API. Cada cambio registra propietario, actor, archivo, fecha del cambio, tipo de edición y valores anterior y nuevo del campo cambiado. Las respuestas de lote y los logs operativos excluyen coordenadas y otros valores sensibles. La vista del propietario distingue origen, edición manual y precisión. La ubicación detallada mantiene la consulta autorizada actual.

### Cronología, orden y filtros

- Los años se ordenan de más reciente a más antiguo. Dentro de un año se muestran primero los meses conocidos en orden descendente y al final **Mes desconocido** con las fechas que solo tienen año. Dentro de un mes se muestran primero los días conocidos en orden descendente y al final **Día desconocido** con las fechas que solo tienen mes. Dentro del día, se ordenan primero las horas conocidas, de más reciente a más antigua, y luego las fotos que solo tienen día. Los empates se resuelven por ID. La biblioteca conserva un grupo final **Fecha desconocida**.
- La vista anual cuenta todos los archivos del año una sola vez. Una vista mensual incluye las fechas que conocen ese mes, aunque falte el día. Los archivos que solo conocen el año se muestran en el grupo de ese año. Los contadores y las portadas usan el mismo alcance y la misma visibilidad que la galería.
- Un filtro por rango inclusivo devuelve un archivo cuando todo el periodo que se conoce está dentro del rango. Del 1 al 31 de agosto de 2005 incluye «agosto de 2005» y excluye «2005». Del 15 al 20 de agosto solo incluye fechas con día conocido dentro del intervalo. Con un solo límite se aplica la misma regla a ese extremo. Las fechas totalmente desconocidas se consultan en su grupo propio.
- Si la fuente ya conserva fecha local, ese calendario gobierna la cronología y los filtros. Si solo existe un instante, se usa su fecha UTC como en la agrupación actual. Los rangos e índices usan límites de periodo y claves de orden internas. La API y la UI conservan la precisión disponible en los valores que exponen.
- La página y el cursor comparten la misma clave de orden. Los cursores que aún estén en uso al actualizar podrán reiniciar la página. Después de una edición que cambie el orden, la galería vuelve a consultar el periodo. Se medirán saltos directos, búsqueda por rango y paginación antes de decidir los índices definitivos.

## Diseño visual y edición en lote

**Visor → Información → Editar información.** Se conserva el panel del visor. La fecha presenta un selector de precisión con solo los campos requeridos. El panel muestra el valor correspondiente, por ejemplo «agosto de 2005», y la procedencia. Las etiquetas se muestran junto a los metadatos, con acciones de añadir y quitar.

**Biblioteca → Etiquetas.** Una lista sencilla con búsqueda y recuento permite crear, renombrar o eliminar etiquetas. Al seleccionar una etiqueta se abre la misma galería filtrada. El selector del visor y del lote reutiliza la búsqueda y la lista paginada.

**Galería → Seleccionar → Editar información.** La barra de selección abre el mismo formulario dentro del diálogo existente. Cada campo empieza en **Sin cambios**. El usuario activa los campos que quiere **Establecer** o **Quitar**. El selector permite **Agregar**, **Quitar** o **Reemplazar** etiquetas en una edición. Reemplazar exige escoger el conjunto final. **Vaciar todas las etiquetas** es una acción explícita que aparece en la revisión.

**Revisar cambios** muestra el número de elementos y únicamente las modificaciones solicitadas. Por ejemplo, **24 archivos seleccionados · Fecha de captura: agosto de 2005 · Agregar Vacaciones**. **Volver a editar** permite ajustar el formulario y **Cancelar** cierra sin escrituras. **Confirmar cambios en 24** aplica la operación. Al terminar se muestran cantidades de actualizados, sin cambios y errores por motivo. **Revisar fallidos** vuelve a consultar las revisiones antes de pedir una nueva confirmación.

### Contrato y seguridad del lote

- Empezar con selecciones explícitas de hasta 500 medios y peticiones de hasta 100 por lote. Validar identificadores, propiedad, visibilidad y acciones mediante los contratos compartidos. Cada campo ausente conserva su valor. La revisión de cambios captura la versión de cada medio y la confirmación envía esas versiones. Si un medio cambió desde la revisión, comparar la versión bajo bloqueo detecta el conflicto y preserva el cambio ajeno. Las ediciones individuales y las de etiquetas incrementan esa misma versión.
- Cada lote lleva un identificador de operación y una huella de las instrucciones, ligados al propietario. Un reintento idéntico recupera el resultado previo; reutilizar el identificador con instrucciones distintas se rechaza. Se propone guardar el resultado por lote y registrar los cambios exitosos en la misma transacción.
- Un elemento conflictivo, retirado o inexistente se informa individualmente. Los identificadores ajenos se tratan como no disponibles. Si falla la transacción completa se puede reintentar ese lote; los lotes confirmados se conservan. Tras guardar, se reutiliza el mecanismo existente de copia JSON pendiente y reconciliación. Aplicar los controles actuales de sesión, CSRF, límites y exclusión de papelera.

## Integridad y compatibilidad

| Riesgo                                                     | Protección propuesta                                                                                                                                                                                                                           |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modificar EXIF, XMP u originales                           | Escribir en PostgreSQL y en las copias JSON derivadas. Comparar byte por byte y con SHA-256 los originales de prueba.                                                                                                                          |
| Perder datos antiguos o correcciones previas               | Formato aditivo, lectura compatible de filas anteriores y conservación de candidatos, fuentes y eventos de edición. Revisar la lectura de copias JSON antiguas y nuevas antes de migrar.                                                       |
| Excluir o duplicar fotos en la cronología                  | Una sola regla para agrupación, contador, filtro, orden y cursor. Probar cambios de periodo, precisión, zona y límites de página.                                                                                                              |
| Sobrescribir cambios concurrentes o duplicar una operación | Revisión por medio, transacciones acotadas e identificadores de lote idempotentes.                                                                                                                                                             |
| Exponer coordenadas o mezclar bibliotecas                  | Propiedad en consultas y claves foráneas compuestas. Autorización al consultar las coordenadas e historial privado.                                                                                                                            |
| Recuperar un catálogo sin sus etiquetas                    | La copia coordinada de PostgreSQL y el volumen conserva etiquetas e historial. La ampliación del formato portable para relaciones nuevas se evalúa en la fase 09. La fase 03 comprobará que la exportación existente sigue siendo verificable. |

## Criterios de aceptación

1. Las etiquetas se pueden crear, renombrar, asignar, quitar y eliminar sin afectar a archivos ni a otras bibliotecas. El mismo medio admite varias etiquetas. Los duplicados normalizados se detectan.
2. Año, mes y día muestran solo la precisión conocida. Un día inexistente se rechaza. Editar y restaurar preserva el origen, las correcciones anteriores y el hash de los archivos.
3. La cronología respeta agrupación y orden en catálogos con precisión mixta. Las pruebas cubren cambios de año, fin de mes, bisiestos, horas locales con distinto UTC, fechas desconocidas, rangos inclusivos, conteos y cursores sin omisiones ni repetición.
4. El diálogo muestra cantidad y resumen antes de confirmar. Cancelar genera cero cambios. Se prueban campos omitidos, borrado explícito, agregar, quitar y reemplazar etiquetas, selección mixta y navegación con teclado en escritorio y móvil.
5. Se prueban dos sesiones en conflicto, lotes parcialmente aplicados, reintentos, actualización de la copia derivada después de un fallo y solicitudes a archivos de otra cuenta.
6. La migración se verifica en PostgreSQL aislado con filas de versiones anteriores. Se medirán tiempo de respuesta, planes de consulta y tamaño de lotes con datos sintéticos antes de aprobar la fase.

## Validación y recuperación

La migración `1760000014000` agrega las relaciones, la revisión de cada medio y el índice de cronología. Usa una [copia coordinada de PostgreSQL y el volumen](../backup.md) para recuperar etiquetas, asociaciones, historial y originales. La reversión de esquema retira las relaciones nuevas y su historial. Para recuperar esas relaciones, restaura una copia que las incluya. La [fase 09](phase-09-storage.md) recoge la ampliación del formato portable.

La [decisión de arquitectura](../adr/020-etiquetas-y-fechas-de-captura.md) explica la relación entre la fecha efectiva, el índice cronológico y la concurrencia del lote.

- Pasaron formato, lint, TypeScript, compilación de API y web, y 101 pruebas en Docker con PostgreSQL 18 limpio.
- Las pruebas cubren tipos de fecha y bisiestos, paginación, aislamiento, conflictos entre dos sesiones, reintentos, cancelación, migración y permisos. Se compararon el SHA-256 y los bytes originales y se verificó la reconciliación de una copia JSON pendiente.
- Con 100.000 filas sintéticas y páginas de 25 elementos, PostgreSQL usó el índice de captura. La primera página y el salto mensual tomaron 0,60 y 0,59 ms. El filtro de un mes pasó de 191 ms a 0,87 ms al acotar por periodo antes de comprobar la precisión. Son tiempos de ejecución SQL del ensayo local, sin latencia HTTP.
- Las pruebas de interfaz verificaron el foco, la revisión y la cancelación en un DOM de pruebas.

## Revisión correctiva

- Dos sesiones podían sobrescribir una corrección individual. Ahora el visor envía la revisión capturada al abrir el editor. Si otra sesión ya guardó cambios, la API rechaza el guardado obsoleto y el visor permite descartar el borrador y cargar la versión actual.
- El renombrado incrementa la revisión de la etiqueta. Si cambia una etiqueta elegida para un lote, se devuelve el motivo y se requiere volver a elegirla. Borrar una etiqueta deja una entrada de historial e incrementa la revisión de los archivos afectados. La vista previa del borrado cuenta todo el catálogo, incluidos Archivo y Papelera, y se revalida en la transacción antes de retirar asociaciones.
- Un resultado de lote se puede recuperar durante siete días. Después, el servidor rechaza ese identificador incluso si ya retiró su resultado. Una operación válida nueva depura hasta 100 resultados vencidos de la misma cuenta. Cada cuenta admite hasta 5.000 resultados vigentes. Los vencidos de una biblioteca inactiva quedan en PostgreSQL hasta que vuelva a aplicar un lote.
- Se aplican límites por cuenta y minuto. Hasta 60 escrituras individuales de información, 20 confirmaciones de lotes, 30 altas o cambios de nombre de etiquetas y 10 solicitudes entre consultas de impacto y borrados. Se conservan los límites de entrada y el control general por IP. El catálogo admite hasta 10.000 etiquetas propias y cada archivo hasta 50.
- La migración `1760000015000` añade revisiones de etiqueta y vencimiento de lotes. El rol de aplicación puede leer, insertar y depurar los resultados de lotes. El historial admite lectura e inserción. La prueba ejecuta la depuración y aplica un lote bajo el rol de aplicación.
- La importación y la restauración seleccionan la fecha con la misma función. Se probó la prioridad de Takeout, EXIF y XMP, la presentación de fechas parciales en las distintas vistas y la conservación del SHA-256 de los originales.

En Chromium se revisó el editor individual y la confirmación masiva con datos de prueba. Se usaron 1366 × 900 y 390 × 844 con temas claro y oscuro. Se comprobó el recorrido por teclado, el foco en la revisión, el retorno al cerrar con Escape, el resultado tras confirmar y el total del borrado en móvil. Las capturas de la sesión muestran estos estados.

Pasaron 107 pruebas en Docker con PostgreSQL 18, además del formato, lint, TypeScript y la compilación. Después de separar las dos escrituras principales del borrado, se volvieron a ejecutar con éxito las cuatro pruebas afectadas y los tipos de la API.

### Borrado con muchas asociaciones

Medición local con archivos sintéticos, bloqueo por propietario y el límite habitual de 10 segundos por sentencia SQL. El WAL incluye las revisiones de los archivos, el historial y la retirada de asociaciones.

| Asociaciones | Vista previa | Transacción | Espera de otra escritura con etiquetas de la misma cuenta | Lectura simultánea | WAL aproximado |
| ------------ | ------------ | ----------- | --------------------------------------------------------- | ------------------ | -------------- |
| 10.000       | 9 ms         | 1,24 s      | 1,21 s                                                    | 2 ms               | 26 MB          |
| 100.000      | 56 ms        | 8,38 s      | 8,37 s                                                    | 10 ms              | 205 MB         |

La revisión de archivos y la inserción de historial se ejecutan por separado dentro de la misma transacción. Con 100.000 asociaciones cada sentencia tomó unos 4,1 segundos, frente a 8,2 segundos cuando se ejecutaron juntas. El borrado mantiene su atomicidad. En equipos más lentos, el volumen de escritura y la espera de otras ediciones de etiquetas de esa cuenta pueden ser mayores.

## Cierre técnico

- Al volver a revisar fallos o lotes vencidos, el diálogo mantiene los resultados acumulados de la selección. El resultado más reciente de cada archivo sustituye al anterior y cada archivo se cuenta una sola vez.
- La revisión masiva admite 30 consultas por minuto por cuenta y el listado de etiquetas admite 60. Cada ruta tiene un contador propio y conserva la protección general por IP. Las pruebas cubren los límites, el acceso desde otra cuenta y los reintentos con fallos o vencimientos.
- Pasaron 109 pruebas en Docker con PostgreSQL 18, además de formato, lint, TypeScript y compilación. Las regresiones del diálogo verifican que los archivos confirmados conservan su resultado al revisar pendientes y que un reintento sustituye el resultado previo del mismo archivo.
