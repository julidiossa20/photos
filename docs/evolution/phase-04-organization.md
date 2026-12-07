# Fase 04 · Centro de organización

**Estado** · En diseño, para aprobación. **Versión objetivo** · `v0.5.0`. [Plan maestro](master-plan.md#5-plan-maestro-aprobado) · [Seguimiento](progress.md)

## Pantalla y flujo

**Organizar** tendrá una entrada en la barra lateral y en **Más** en móvil. Usará el encabezado y los botones de Photos. Debajo de **Continuar organizando**, una frase mostrará cantidades reales de revisados, pendientes y omitidos. Una lista compacta abrirá las categorías directamente en Fotografías.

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

## Modelo y API propuestos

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

La validación de esta intervención es documental. El alcance inicial requiere aprobación del diseño. Capturas de pantalla, archivos grandes y las funciones de fases posteriores no se añaden a la lista inicial.
