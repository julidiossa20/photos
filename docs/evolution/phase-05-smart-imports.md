# Fase 05 · Importaciones inteligentes

**Estado** · Implementación completada, pendiente de revisión independiente. **Versión objetivo** · `v0.6.0`.

La fase 04 está cerrada técnicamente. La versión local es `0.5.0` y la [guía de usuario](../user-guide/README.md) cubre el producto disponible hasta esa versión. Esta fase entrega importaciones inteligentes y un centro de ayuda dentro de Photos. La primera entrega incorpora Ayuda y consolida la guía hasta la fase 04. La segunda desarrollará las importaciones y su documentación en paralelo. [Seguimiento](progress.md)

## Capacidades verificadas en la implementación

| Flujo                   | Qué existe                                                                                                                                                                                                                                                                                        | Qué falta                                                                                                                                                                                                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Archivos sueltos        | Subida de JPEG, PNG y MP4, varios archivos en el selector y una transferencia por archivo. El formulario informa progreso, errores y reintentos. Android dispone de cola local opcional.                                                                                                          | Identidad de lote, inventario previo verificable y resultado por archivo recuperable desde otra sesión.                                                                                                                                                                                          |
| Carpetas normales       | La CLI del servidor recorre carpetas con límite de profundidad y usa el mismo servicio de registro. Cuenta completados, fallidos e incompatibles.                                                                                                                                                 | Selector web para carpetas ajenas a Takeout, informe individual persistente y organización opcional.                                                                                                                                                                                             |
| Takeout web             | La carpeta del navegador se prepara por flujo con manifiesto. El trabajo persistente reutiliza los insumos completos para reintentar. En bandeja autorizada ya hay revisión e importación de carpetas o ZIP en varias partes.                                                                     | Cargar ZIP y varias partes desde el navegador con preparación acotada y confirmación explícita. El recuento local de la carpeta es un adelanto, mientras que la revisión de la bandeja es un inventario basado en entradas y JSON.                                                               |
| Takeout y metadatos     | La CLI y la bandeja usan ZIP64, límites de entradas y descompresión y verificación de tamaño y CRC. Se asocian JSON por ruta y nombre cuando hay una coincidencia clara. Se clasifican carpetas anuales, grupos, JSON huérfanos y ambiguos. Se conservan JSON admitidos y metadatos normalizados. | Mostrar incidencias por entrada y separar evidencia de álbum, agrupación cronológica y ruta ambigua. Explicar claramente archivos sin JSON, con JSON excedido o con conflictos.                                                                                                                  |
| Originales y derivados  | El servicio calcula SHA-256 por flujo, valida formato y tamaño, sincroniza el temporal y publica sin sobrescribir. Verifica tamaño y SHA-256 si el original físico ya existe. Se guardan apariciones por propietario. El worker genera miniaturas y vistas previas por separado.                  | Distinguir en el informe original nuevo, reutilizado y verificado, original inaccesible y derivado pendiente o fallido. Un reintento de Takeout omite entradas ya marcadas como terminadas, así que ese estado por sí solo no prueba la integridad actual del archivo.                           |
| Recuperación e informes | Takeout conserva trabajos y entradas de medios en PostgreSQL. La web muestra el último estado, permite cancelar o reintentar y lista hasta 20 trabajos recientes. La API puede paginar entradas.                                                                                                  | Mostrar y descargar un informe de todas las entradas inventariadas, incluidas descartadas y auxiliares. Distinguir transferencia incompleta, procesamiento pendiente y organización incompleta. Actualmente, eliminar un registro multimedia puede retirar por cascada su entrada del historial. |
| Organización y sesión   | Existen carpetas virtuales, álbumes, etiquetas, agrupaciones de Takeout confirmadas por el usuario y el recorrido filtrado de Organizar.                                                                                                                                                          | Permitir elegir destinos antes de incorporar, consultar por importación y continuar desde el filtro de ese trabajo.                                                                                                                                                                              |

## Avance actual

- El centro de ayuda autenticado ya usa la guía Markdown, búsqueda local, tareas frecuentes, ejemplos guiados y enlaces contextuales.
- La pantalla de importación Takeout muestra cinco estados: seleccionar, analizar, revisar, importar y organizar.
- La revisión presenta el destino predeterminado **Solo en Fotografías** y las incidencias disponibles del inventario.
- Los trabajos terminados muestran conservados, errores y el total inventariado. El informe se consulta por páginas y puede descargarse como JSON privado desde el navegador.
- La revisión permite elegir álbumes existentes y etiquetas existentes sin crear colecciones automáticamente.
- Los trabajos terminados ofrecen **Organizar esta importación**, que abre Fotografías con el identificador del lote conservado en la consulta.
- El catálogo admite el filtro por importación y muestra cada recuerdo por su identificador una sola vez.
- La conservación ya existente usa SHA-256, publicación sin sobrescritura, reintentos y estados persistentes. Los destinos opcionales, ZIP web completos y el informe integral todavía requieren validación antes de considerarse cerrados.

## Matriz de cierre

| Área                              | Estado verificable        | Evidencia                                                                                                     |
| --------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Ayuda autenticada y guía          | Implementado y verificado | 51 pruebas web y evidencia visual previa                                                                      |
| Archivos individuales             | Implementado y verificado | Subida por archivo, reintento y pruebas de integración                                                        |
| Carpetas normales desde navegador | Implementado parcialmente | Selector web incorporado; falta validación visual y ZIP con organización opcional                             |
| Takeout por carpeta               | Implementado y verificado | Pruebas HTTP, SHA-256, JSON y aislamiento PostgreSQL                                                          |
| ZIP por navegador                 | Implementado parcialmente | Recepción de varias partes y reutilización interna; falta confirmación previa y prueba HTTP dedicada          |
| ZIP por bandeja                   | Implementado parcialmente | Revisión e importación existentes; faltan pruebas completas de todas las partes                               |
| Recuperación y cancelación        | Implementado parcialmente | Reintento persistente y cancelación existentes; vencimiento y limpieza conservadora requieren ensayos finales |
| Destinos previos                  | Implementado parcialmente | Solo en Fotografías, álbumes y etiquetas; falta crear álbum confirmado desde el asistente                     |
| Informe integral                  | Implementado parcialmente | Entradas auxiliares, incompatibles y dañadas en PostgreSQL; faltan derivados y organización por entrada       |
| Filtro Organizar esta importación | Implementado y verificado | Consulta y catálogo filtrado por identificador                                                                |
| Seguridad y aislamiento           | Verificado parcialmente   | Pruebas PostgreSQL de propiedad, cuotas y rutas; faltan ensayos de ZIP bombs y sustitución                    |
| Rendimiento 100/1.000/10.000      | No verificado             | Sin mediciones reales registradas                                                                             |

### Evidencia y límites actuales

- El ensayo aislado de [medios con PostgreSQL](../../apps/api/tests/media.integration.test.ts) pasó 36/36 pruebas.
- Se verificaron tipos, lint, 89 pruebas rápidas y la compilación web.
- La validación visual autenticada no pudo completarse sin restaurar el entorno local y una cuenta activa.
- No se registran mediciones reales con 100, 1.000 y 10.000 archivos.
- Los ZIP web reciben varias partes y las conservan por recuperación, pero todavía requieren una prueba HTTP dedicada y confirmación previa de destinos antes de aprobar el flujo completo.

El diagnóstico se basa en [importación](../imports.md), [almacenamiento](../storage.md), [metadatos](../metadata.md), [procesamiento](../processing.md) y el código de [importadores](../../apps/api/src/modules/imports/), [catálogo](../../apps/api/src/modules/media/catalog.ts) y [pantalla actual](../../apps/web/src/components/pages/Library/LibraryManagement.tsx). Las pruebas existentes cubren carga autenticada, idempotencia, cuota, reinicio de Takeout, SHA-256 y aislamiento. La matriz de esta fase especifica lo que todavía hay que demostrar.

## Propuesta funcional y visual

Mantener **Importaciones** como entrada y **Subir** como acceso directo al mismo flujo. Usar pasos breves y volver al paso anterior sin perder una preparación válida.

| Paso                     | Qué verá y hará la persona                                                                                                                                                                                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Seleccionar contenido | Elegir archivos, carpeta, uno o varios ZIP de una misma exportación, o una fuente de la bandeja si está autorizada. Identificar cuándo Photos tiene que recibir los bytes antes de analizarlos y mantener visible qué se transfirió.                                                                                     |
| 2. Analizar              | Mostrar progreso de recepción y análisis por separado. Indicar fotos, vídeos, tamaño, compatibles, auxiliares, dañados y metadatos que necesitan atención. Presentar espacio adicional como estimación hasta verificar el contenido. Un nombre, tamaño o fecha coincidente solo es un indicio.                           |
| 3. Revisar la propuesta  | Mostrar los resultados y la opción predeterminada **Solo en Fotografías**. Permitir elegir un álbum existente, crear uno nuevo o confirmar las carpetas virtuales y álbumes sugeridos. Las etiquetas existentes son opcionales y se eligen expresamente. Mostrar una lista resumida de destinos y permitir modificarlos. |
| 4. Confirmar e importar  | Fijar contenido, revisión del inventario y destinos. Mostrar archivos conservados y pendientes sobre el total inventariado. Permitir detener lo pendiente y volver a la pantalla con el progreso confirmado.                                                                                                             |
| 5. Consultar y organizar | Mostrar incorporados, ya existentes verificados, pendientes, fallidos recuperables, incompatibles, dañados, auxiliares, conflictos de metadatos, cancelados y sin procesar. Indicar para cada archivo si el original quedó protegido. Dar acceso al informe y a **Organizar esta importación**.                          |

Usar un panel por paso con una acción principal, avisos cerca del problema y filas completas para las incidencias. Reutilizar `PageHeading`, `Panel`, `Button`, `Feedback`, `Icon`, controles nativos, y los selectores `CollectionPicker` y `TagPicker`. La revisión abre `LibraryPage` y el visor existentes. Conservar tokens, teclado, foco, ambos temas y diseño móvil. El flujo será el mismo en pantallas pequeñas, con resultados paginados y acciones visibles al final de cada paso.

Ejemplo de la revisión antes de importar, con cifras ilustrativas.

```text
Importaciones
Revisar contenido

712 fotos · 38 vídeos · 4,2 GiB
12 archivos auxiliares · 2 archivos requieren atención
[Ver incidencias]

Destino
◉ Solo en Fotografías
○ Elegir un álbum
○ Conservar carpetas virtuales

[Volver]  [Confirmar importación]
```

La estructura propuesta para carpetas normales conserva los niveles intermedios como carpetas virtuales y presenta los grupos con archivos como álbumes sugeridos. Ante un nombre existente, muestra el destino y pide explícitamente reutilizarlo o elegir otro. En Takeout, las carpetas anuales se tratan como contexto cronológico. Las agrupaciones con evidencia explícita se ofrecen como destinos. Las ambiguas se mantienen como procedencia y solo pasan a una colección por elección del usuario. La vista previa muestra el número de carpetas y álbumes que se crearían antes de confirmar.

## Propuesta técnica y garantías

1. **Un ciclo de trabajo sobre las piezas existentes.** Ampliar `import_jobs` e `import_entries` con tipo de fuente, revisión del inventario, opciones confirmadas y resultado de cada entrada. Reutilizar el catálogo y su clave de procedencia. Registrar todos los tipos de entrada, con etiquetas visibles de resultado y causas; conservar las filas del informe aunque se elimine del catálogo el archivo relacionado. Revisar la migración con informes de Takeout existentes.
2. **Lectura acotada.** Las fuentes del navegador se preparan en el volumen con un manifiesto, límites acumulados y rutas de trabajo derivadas de identificadores internos. Usar rutas relativas validadas solo como datos. Para ZIP, reutilizar el lector incremental y verificar tamaños, CRC y límites efectivos. Las fuentes del servidor se mantienen de solo lectura y solo se abren desde ubicaciones autorizadas. Validar o detectar sustituciones de archivo entre análisis y ejecución. El inventario clasifica por reconocimiento disponible y deja los candidatos sin comprobación como tales. Evitar leer dos veces los mismos bytes si se puede verificar y conservar el mismo temporal exclusivo.
3. **Publicación y verificación.** Reutilizar `registerOriginal` y la escritura por flujo de `withStagedOriginal`. Comprobar formato real, tamaño y SHA-256, sincronizar y publicar atómicamente sin sobrescritura, y confirmar el catálogo y las referencias recuperables. Si ya hay un objeto, comprobar su disponibilidad e integridad antes de declarar «ya existente y verificado». Un objeto ausente o inconsistente se informa para resolverlo y conserva la fuente. Si el catálogo falla después de publicar, la recuperación reutiliza el original verificado. La inspección detecta huérfanos, y la fase deja su limpieza fuera del alcance.
4. **Procedencia, metadatos y asociaciones.** Mantener los JSON admitidos con sus bytes y registrar los no utilizables, sus conflictos y límites. Añadir apariciones y asociaciones explícitas sin duplicar la copia física, alterar correcciones vigentes, alterar el estado de revisión ni inferir fechas o zonas horarias. Los archivos con los mismos nombres y bytes distintos se incorporan por separado y las versiones similares, ráfagas y ediciones mantienen sus originales. Un fallo de enriquecimiento puede aparecer como incidencia de un original ya conservado. El motivo se registra por separado de un fallo de conservación.
5. **Reanudación con límites.** Extender los bloqueos y claves existentes para coordinar preparación, cancelación y reintento. Los insumos completos conservados permiten continuar el procesamiento tras reiniciar. Las transferencias incompletas requieren volver a seleccionar las fuentes o reenviar la parte pendiente completa. Cancelar detiene lo pendiente, conserva los originales confirmados y deja el resultado registrado. La preparación recuperable vence inicialmente a las 48 horas. La limpieza exige que el trabajo esté inactivo, que ningún proceso use los archivos y que los originales confirmados estén protegidos. Para retirar un insumo sin incorporar se debe garantizar su recuperación desde una copia de origen. Si el insumo podría ser la única copia, se conserva, se informa que aún no está incorporado y se limita la admisión de nuevas transferencias mediante cuotas por cuenta y volumen. El informe indica el vencimiento, qué está protegido y cómo volver a proporcionar una parte recuperable.
6. **Salida a Organizar.** Filtrar el catálogo propio por el identificador de importación usando la relación de sus entradas y devolver cada archivo una sola vez aunque aparezca en varias partes. Combinar el filtro con estado de revisión y categorías existentes y conservarlo al continuar. La fecha de incorporación queda separada de la captura. Los recuerdos realmente nuevos empiezan pendientes. Los ya conocidos conservan su estado. Mostrar el resultado de conservación y de las asociaciones por separado, de modo que un fallo al añadir a un álbum pueda reintentarse sin volver a publicar el original.

**Invariantes.** El flujo solo lee los archivos de origen. Los originales publicados permanecen inmutables. Una cancelación, el fallo de una miniatura o la falta de metadatos jamás autorizan retirar un original. Las conversiones son derivados independientes. El nombre, la calidad, la resolución, el desenfoque y la similitud visual pueden aportar contexto, pero no permiten excluir un archivo. Solo se declara protegido tras verificar los bytes y confirmar su referencia de catálogo. Los archivos fallidos, rechazados o sin procesar quedan identificados explícitamente.

## Riesgos y controles a comprobar

| Riesgo                                                         | Control propuesto                                                                                                                                                                                                                                                                                            |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Falso éxito con volumen ausente, insuficiente o archivo dañado | Comprobar identidad y espacio del volumen, medir bytes reales y verificar integridad antes de registrar éxito. Distinguir error de original y de derivado.                                                                                                                                                   |
| Caída entre temporal, publicación y confirmación               | Repetir por entrada con la misma identidad y verificar objetos existentes. Simular interrupciones en cada frontera. Verificar directorios sincronizados en el entorno Linux de despliegue. La pérdida de energía requiere un ensayo aparte.                                                                  |
| ZIP manipulados, descompresión excesiva o rutas inseguras      | Validar nombres, rutas y tipos contra entradas no confiables. Rechazar escapes, colisiones y enlaces. Aplicar límites de tamaño, proporción, recuento, profundidad, temporales y tiempo a los flujos reales. Usar los extractores como procesos acotados, sin interpretar nombres en comandos.               |
| Sobreconsumo por lotes y concurrencia                          | Cuotas por propietario, presupuesto temporal y global, paginación, bloqueo de trabajo y transiciones idempotentes. Mantener el despliegue en el monolito existente.                                                                                                                                          |
| Acceso cruzado o filtración de información                     | Autorizar propietario en cada transición, informe, filtro y archivo preparado. Mantener CSRF, validar parámetros, usar SQL parametrizado y evaluar permisos mínimos de migración y aplicación. Los informes son privados y los registros técnicos omiten rutas físicas, coordenadas, cuerpos y credenciales. |
| Asociaciones incorrectas de Takeout                            | Preservar rutas Unicode y nombres de origen. Contrastar archivo, JSON y parte. Tratar un candidato ambiguo como incidencia y conservar los valores de sus fuentes. La igualdad de SHA-256 no implica igualdad de nombres, procedencia ni organización.                                                       |

Los límites publicados para las fuentes actuales figuran en la [guía técnica de importación](../imports.md). La propuesta usa las dependencias, el motor de almacenamiento y el entorno de ejecución actuales.

## Centro de ayuda dentro de Photos

**Entrada y recorrido.** Ayuda está en **Gestionar** en escritorio y en **Más** en móvil, dentro de la sesión. Cada artículo tiene una dirección propia. Fotografías, Álbumes, Etiquetas, Organizar, Importaciones, el visor y Perfil ofrecen enlaces contextuales.

**Vista principal y artículos.** El buscador local ignora diferencias de mayúsculas y tildes. Las coincidencias abren el apartado correspondiente. Las categorías tienen iconos y descripciones y el índice destaca ejemplos, atajos y preguntas frecuentes. Los artículos incluyen un índice de apartados, pasos, capturas responsivas y enlaces relacionados.

**Una sola fuente.** La compilación genera el contenido, los enlaces y el índice desde la [guía Markdown](../user-guide/README.md). La decisión de usar un parser de compilación con una lista explícita de elementos y destinos está en el [ADR 022](../adr/022-centro-de-ayuda.md).

## Orden aprobado

1. **Ayuda y guía consolidada.** Implementar y validar el centro autenticado y presentarlo a revisión independiente antes de continuar.
2. **Selección y análisis.** Preparar cada ZIP por separado y verificar su integridad. Reenviar solo las partes incompletas. Actualizar [Importaciones](../user-guide/imports.md) con los pasos disponibles y el vencimiento de la preparación.
3. **Confirmación y conservación.** Elegir **Solo en Fotografías** por defecto y pedir confirmación antes de crear carpetas o álbumes. Completar en la guía los recorridos de una carpeta antigua y de Takeout en partes, y la distinción entre archivos guardados y pendientes.
4. **Resultados y Organizar.** Incorporar el informe paginado, la descarga privada JSON y el recorrido a Organizar. Actualizar [Importaciones](../user-guide/imports.md), [Organizar](../user-guide/organize.md) y [Ejemplos](../user-guide/examples.md) según corresponda.

Los pasos 2 a 4 forman la segunda entrega. A partir de la fase 06, desarrollo y documentación se entregan juntos, salvo indicación expresa del usuario.

## Evidencias del centro de ayuda

- Chromium con una cuenta sintética de PostgreSQL, en escritorio de 1440 × 900 y vista móvil de 390 × 844, con los temas claro y oscuro. Se comprobó la entrada por **Gestionar** y **Más**, la redirección al inicio de sesión, el foco por teclado al abrir un resultado con ancla, la recuperación de una búsqueda vacía, la carga de una captura con texto alternativo y el desplazamiento al comienzo de un artículo nuevo. El índice y los artículos comprobados ajustaron al ancho de pantalla.
- Biome, TypeScript, 47 pruebas web y del cliente API, y compilación web correctos. Las regresiones cubren la autenticación, el acceso contextual de Organizar, la búsqueda por contenido y el tratamiento del HTML y los enlaces inseguros.
- La suite completa pasó 136 pruebas en Docker con PostgreSQL aislado, incluidas importación HTTP, recuperación, aislamiento y organización de catálogo. Las etapas Docker de compilación web incluyeron los artículos y sus imágenes. Vite señaló que el paquete principal supera su umbral de 500 kB. Ayuda se carga en un paquete separado.
- La implementación web añadió destinos existentes confirmados, informe paginado, descarga JSON y filtro de Organizar por identificador de importación. La suite web pasó 51 pruebas y el control rápido pasó 89 pruebas.

## Validación de la implementación posterior

- **Integridad.** Comparar SHA-256 de las fuentes antes y después y de los originales aceptados. Incluir JPEG, PNG, MP4, archivos grandes, nombres iguales con bytes distintos, mismos bytes con nombres distintos, ediciones, similares, Unicode, subcarpetas, Takeout dividido, ZIP64, auxiliares, formatos incompatibles, daños, etiquetas y datos contradictorios. Verificar asociaciones, procedencias, correcciones y revisión conservadas.
- **Recuperación.** En un entorno aislado, reiniciar durante preparación, publicación y generación de derivados. Simular disco lleno, volumen ausente y original reutilizable dañado. Cancelar entre archivos, reintentar y comprobar que el informe distingue estados sin falsos éxitos. Cada entrada inventariada debe tener un resultado.
- **Seguridad.** Probar cuentas separadas, rutas y fuentes inválidas, límites de descompresión y tiempo, solicitudes concurrentes y ausencia de metadatos privados en errores y registros. Revisar migración y permisos de PostgreSQL en un entorno dedicado.
- **Rendimiento.** Medir inventario, incorporación, RSS, espacio temporal, PostgreSQL, derivados y reintentos con 100, 1.000 y, si el entorno lo permite, 10.000 archivos. Registrar tamaños y condiciones del ensayo y diferenciar resultados de estimaciones.
- **Usabilidad.** Comprobar en navegador real ambos temas, escritorio y móvil. Probar teclado, estados vacíos, transferencia incompleta, resultado parcial, destino opcional y continuación en Organizar con el filtro conservado. Verificar los recorridos de una carpeta antigua y de Takeout en la [guía de usuario](../user-guide/imports.md) al incorporar cada flujo.
- **Centro de ayuda.** Comprobar que los artículos se generan desde la guía única, que las capturas tienen texto alternativo y que los enlaces directos, anclas y relacionados funcionan. Probar búsqueda por contenido con tildes y sin ellas, resultados vacíos, redirección sin sesión, focos visibles, escritorio y móvil en ambos temas. Revisar que la compilación declare los vínculos rotos, incluya solo recursos autorizados y no exponga archivos técnicos ni datos privados.
- **Cierre conjunto.** Verificar instrucciones y ejemplos contra la aplicación, registrar evidencias y obtener la revisión independiente de las importaciones y su ayuda. Los criterios de conservación y recuperación se cierran junto con los de documentación, usabilidad y diseño visual.
