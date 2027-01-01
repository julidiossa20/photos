# Sistema de diseño de Photos Web

El diseño de la estructura privada, Fotografías, Álbumes, el visor con información y la navegación móvil está aprobado como base de v0.1.0. Las mejoras funcionales conservan la identidad y los patrones existentes. La consolidación añade estados y acciones de recuperación en [Importaciones](evolution/phase-00-consolidation.md#evidencias-y-validación).

## Identidad y tokens

El verde identifica la marca, la acción principal, la navegación activa y la selección. Nada más: fondos, tarjetas y paneles son neutros para que las fotos sean protagonistas. El símbolo de Photos es una fotografía con esquinas redondeadas. Se reutiliza en la cabecera y el favicon. [ADR 032](adr/032-sistema-de-diseno-y-criterios-de-presentacion.md)

Los tokens viven en `packages/ui/src/theme.css` y los consumen todas las aplicaciones web (Photos, Documents, Home y el portal). Los nombres existentes se conservan; los nuevos se añaden como alias. No dupliques valores en los módulos CSS: usa siempre `var(--token)`.

| Uso                     | Token                                     | Claro     | Oscuro    |
| ----------------------- | ----------------------------------------- | --------- | --------- |
| Fondo de la aplicación  | `--background`                            | `#f6f8f7` | `#101211` |
| Superficie              | `--surface`                               | `#ffffff` | `#191c1a` |
| Superficie secundaria   | `--surface-secondary`                     | `#eaf0ec` | `#222723` |
| Superficie elevada      | `--surface-elevated`                      | `#ffffff` | `#222723` |
| Texto principal         | `--text-primary`                          | `#18221c` | `#eef2ef` |
| Texto secundario        | `--text-secondary`                        | `#58685e` | `#a4afa8` |
| Borde                   | `--border`                                | `#dce4de` | `#343b36` |
| Acción principal y foco | `--primary`, `--focus`                    | `#237c58` | `#86d4ad` |
| Navegación activa       | `--active`                                | `#237c58` | `#247b55` |
| Selección suave         | `--selection`, `--primary-subtle`         | `#ddf0e5` | `#1c3328` |
| Correcto                | `--success`                               | `#1c7a4d` | `#34b77a` |
| Advertencia             | `--warning`                               | `#8a5a00` | `#eab65d` |
| Error                   | `--danger`                                | `#b3353b` | `#e36c70` |
| Información             | `--info`                                  | `#2c68b0` | `#639fe5` |
| Visor y presentaciones  | `--viewer-background`, `--viewer-overlay` | `#0b0d0c` | `#0b0d0c` |

En tema claro los colores funcionales se oscurecen para alcanzar contraste AA con texto. Cada uno tiene su variante `-subtle` para fondos de aviso. El visor y las presentaciones son siempre oscuros (`--viewer-*`, `--frame-ink`) en ambos temas. La preferencia inicial sigue el dispositivo. El menú de cuenta permite elegir Sistema, Claro u Oscuro.

| Grupo      | Tokens                                                                                                                                                                                          |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tipografía | `--font-family` (Inter si está instalada, si no la del sistema; sin CDN), `--font-caption` 12, `--font-small` 13, `--font-base` 14, `--font-body` 15, `--font-section` 20, `--font-title` 24–32 |
| Espaciado  | `--space-1` 4, `--space-2` 8, `--space-3` 12, `--space-4` 16, `--space-6` 24, `--space-8` 32 (5, 10 y 12 por compatibilidad)                                                                    |
| Radios     | `--radius-xsmall` 4, `--radius-small` 8, `--radius-control` 10, `--radius` 12, `--radius-large` 14, `--radius-pill`                                                                             |
| Tamaños    | `--control-height` 40 (36 en densidad compacta), `--control-height-compact` 34, `--control-height-touch` 44, `--icon-size` 20                                                                   |
| Sombras    | `--shadow-card`, `--shadow`, `--shadow-raised`, `--shadow-bar`                                                                                                                                  |
| Movimiento | `--duration-fast`, `--duration-base`, `--duration-slow`, `--ease-standard`; valen 0 con `prefers-reduced-motion: reduce`                                                                        |
| Capas      | `--z-sticky`, `--z-header`, `--z-drawer`, `--z-dialog`, `--z-toast`, `--z-tooltip`                                                                                                              |
| Puntos     | 360, 600, 768, 960, 1280 y 1600 px (`--bp-*`, como referencia; las media queries usan los valores literales)                                                                                    |

En pantallas táctiles o por debajo de 768 px los controles suben a 44 px. En móvil, `--app-bottom-inset` indica la altura de la navegación inferior para que `ActionBar` quede por encima; dentro de los diálogos vale 0. `Icon` reúne los iconos de línea y `IconButton` aporta el nombre accesible y el área de interacción.

## Primitivas compartidas

`packages/ui` exporta las piezas comunes. Reutilízalas antes de crear estilos propios.

| Necesidad                           | Primitiva                                                                                                                                                                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Bloque con título, texto y acciones | `Card` (`title`, `description`, `actions`, `level`)                                                                                                                                                                                  |
| Etiqueta, ayuda y error de un campo | `FormField` (render prop con `id` y atributos ARIA) y `FormGrid` (una columna en móvil, dos en anchos amplios)                                                                                                                       |
| Elegir una opción con explicación   | `ChoiceGroup` + `ChoiceCard` (radio con icono, título y descripción)                                                                                                                                                                 |
| Elegir varias imágenes              | `SelectableGrid` + `SelectableTile` (check verde en la esquina)                                                                                                                                                                      |
| Asistentes por pasos                | `Stepper` (numerado, línea de progreso, pasos anteriores navegables)                                                                                                                                                                 |
| Resumen lateral                     | `SummaryLayout` (lateral en escritorio, debajo en móvil)                                                                                                                                                                             |
| Cancelar, Atrás, Siguiente          | `ActionBar` (fija abajo en móvil con área segura)                                                                                                                                                                                    |
| Activar o desactivar                | `Switch` (`role="switch"`)                                                                                                                                                                                                           |
| Ruta de navegación                  | `Breadcrumbs`                                                                                                                                                                                                                        |
| Ayuda breve                         | `Tooltip` (teclado, ratón y táctil) o `FieldHelp`                                                                                                                                                                                    |
| Subir archivos                      | `FilePicker`                                                                                                                                                                                                                         |
| Diálogos                            | `Dialog` (pantalla completa en móvil, `side` para panel lateral) y `ConfirmDialog` para acciones destructivas                                                                                                                        |
| Progreso de tareas                  | `OperationProgress` y `OperationList` (ver abajo)                                                                                                                                                                                    |
| Errores de formulario               | `FormField` + `FieldError` y `FormErrorSummary`                                                                                                                                                                                      |
| Otros                               | `Button`, `IconButton`, `InputField`, `SelectField`, `SearchField`, `CheckboxField`, `Tabs`, `ContextMenu`, `Pagination`, `ProgressBar`, `Skeleton`, `EmptyState`, `Feedback`, `StatusBadge`, `Panel`, `PageHeading`, `WorkspaceNav` |

### Aplicarlas en otra aplicación

1. Importa `@photos/ui/theme.css` una vez en la entrada y elimina colores, radios y sombras literales de los módulos: sustitúyelos por tokens.
2. Formularios: envuelve cada control en `FormField` dentro de `FormGrid`; las acciones van en `ActionBar` (Cancelar a la izquierda de la principal).
3. Opciones excluyentes con explicación (tipo de documento, periodicidad): `ChoiceGroup` + `ChoiceCard`. Procesos de varios pasos (subida, relación de documentos): `Stepper` + `SummaryLayout`.
4. Tarjetas y listas: `Card` con superficie neutra y borde sutil; reserva `--selection` para lo elegido.
5. Elección de miniaturas o documentos en rejilla: `SelectableGrid` + `SelectableTile`.
6. Estados: `Skeleton` al cargar, `EmptyState` sin datos o con error y `ConfirmDialog` antes de borrar.

### Progreso de operaciones

`@photos/ui/OperationProgress` muestra cargas, descargas, importaciones y trabajos del servidor con el mismo formato.

- `OperationProgress({ operation, now?, staleAfterMs? })` pinta una fila con icono, nombre, estado (`queued`, `running`, `completed`, `failed`, `cancelled` o `handed-off` para «Descarga iniciada»), detalle de la fase real, barra, porcentaje, «X de Y archivos», tamaño transferido y total, velocidad, tiempo restante, error, resultado y acciones.
- `OperationList({ operations, title = 'Transferencias y operaciones', actions? })` agrupa varias filas en una lista compacta y no se muestra si está vacía.
- `Operation` admite `percent` (porcentaje informado por la fuente), `completedItems`/`totalItems`, `transferredBytes`/`totalBytes`, `bytesPerSecond` y `updatedAt` (ms). El porcentaje sale de `percent`, de los bytes o de los elementos, por ese orden; si la fuente no informa ninguno, la barra es indeterminada con el texto «Procesando…». Nunca se inventa un porcentaje ni se usa un temporizador.
- Si la operación sigue activa y `now - updatedAt` supera `staleAfterMs` (15 s por defecto), aparece «Sin noticias del servidor: última actualización hace…». Pasa `now` con la hora del último sondeo para que el render sea puro.
- `useTransferRate(bytes)` mide la velocidad con los eventos reales de progreso (media móvil) y `formatBytes`/`formatDuration` dan el formato español.
- Cuando el navegador gestiona la descarga, usa `status: 'handed-off'` o un aviso «Descarga iniciada» sin porcentaje. En cargas desde el navegador indica qué ocurre si se cierra la página.

### Errores de formulario

`FormField` marca el control con borde rojo y muestra el mensaje debajo (`FieldError`). `hintTone="valid"` pinta la ayuda en verde para indicar el rango aceptado. `FormErrorSummary({ issues, onSelect })` va encima de las acciones con el texto «Corrige el campo X antes de guardar», recibe el foco al aparecer (`focus={false}` cuando el formulario enfoca el campo con error) y cada enlace lleva al campo. `formFeedback` aporta `revealField` (abre secciones plegadas y enfoca) y `showFieldErrors` (convierte los `issues` de Zod del servidor en mensajes por campo). Cada mensaje dice qué falla y qué hacer; evita «Error al guardar» o «Revisa los datos».

Contrato del servidor: `parseInput` (`@photos/server-core/validation`) responde `400 INVALID_INPUT` con `error.issues: { path, message }[]` (hasta 40, mensajes en español generados por `formIssues` de `@photos/shared`). El cliente los recibe en `ApiError.issues`. Photos, Documents y Home usan `useFormErrors()` de `@photos/ui/useFormErrors` en los formularios que envían datos: en el `catch`, `setError(formErrors.show(form, failure) ?? message(failure))` coloca cada mensaje debajo del control cuyo `name` coincide con la ruta completa, su último segmento de texto o `path[0]` (con `aria-invalid` y `aria-describedby`), enfoca el primero sin borrar lo escrito y devuelve `''` cuando todos los errores tienen campo, el texto «Corrige este dato: …» para los que no lo tienen o `undefined` si no es un error de validación. Pinta `{formErrors.summary}` antes de las acciones (aparece con dos o más campos y cada enlace lleva al campo) y llama a `formErrors.clear()` al reenviar. `showIssues(form, issues)` hace lo mismo con errores validados en el cliente, `fieldErrors` expone el mapa campo → mensaje e `inputErrorMessage(error)` da el texto para avisos sin formulario. Los controles controlados también necesitan `name`. `serverFieldErrors(form, error)` de Photos y `showFieldErrors` siguen disponibles para formularios que pintan `FieldError` por su cuenta.

## Estructura y componentes

| Ancho         | Navegación                                                          | Galería                         |
| ------------- | ------------------------------------------------------------------- | ------------------------------- |
| Desde 1024 px | Cabecera de 64 px y barra lateral de 232 px, plegable a 72 px       | Filas justificadas              |
| 768–1023 px   | Cabecera de 64 px y barra lateral de iconos de 72 px                | Filas justificadas              |
| Hasta 767 px  | Cabecera de 56 px y barra inferior con Fotos, Álbumes, Buscar y Más | Tres columnas. Dos hasta 325 px |

- `LibraryLayout` reúne `LibraryTopbar` y `LibraryNavigation`. La cabecera lleva a la búsqueda, subida de archivos y cuenta. La barra inferior respeta el área segura. El diseño mantiene un enlace para saltar al contenido.
- `MediaGrid` agrupa por mes y ofrece una sección para los archivos sin fecha conocida. Conserva el orden del catálogo. Las filas de escritorio respetan las proporciones, con un tamaño moderado para la última fila. En móvil se usan recortes cuadrados. `MediaCard` indica favorito, selección y duración del vídeo cuando corresponde.
- `SelectionToolbar` aparece al elegir Seleccionar. Muestra el conteo y las acciones disponibles para la vista. Reutiliza el diálogo de álbumes. Los controles de selección exponen su estado a tecnologías de asistencia.
- `AlbumsPage` muestra carpetas antes que álbumes, con cuadrícula o lista, portadas disponibles y conteos directos. Las rutas de navegación muestran los antecesores. La búsqueda añade la ubicación a cada resultado. El mismo selector de destinos se usa para mover colecciones y para añadir archivos a álbumes. [Evidencias de organización](evolution/phase-02-folders-albums.md#resultados-de-la-fase)
- `MediaViewer` usa todo el espacio disponible. Ofrece navegación anterior y siguiente, zoom para fotos y controles nativos para vídeo. Información abre un panel lateral en escritorio y una hoja inferior en móvil. Aquí se muestran los datos disponibles del archivo y las acciones de álbum. Al regresar desde la galería se recupera el elemento enfocado y la posición. Escape cierra la capa activa.

## Estados y reutilización

En Fotografías, **Años / Meses / Fotos** cambia el nivel de exploración y **Densidad** ajusta las filas a 140, 200 o 260 px de altura objetivo. En móvil se usan cuatro, tres o dos columnas, con dos en la densidad normal en anchos de 325 px o menos. Desde 1100 px, la cronología lateral usa una franja de 88 px, desplazamiento independiente y años y meses seleccionables. En anchos menores, el periodo actual abre un selector accesible que conserva la navegación inferior. [Evidencias de cronología](evolution/phase-01-timeline.md#resultados-de-la-fase)

- Usa `Button`, `IconButton`, los campos de formulario de `components/core` y `Dialog` para patrones compartidos. Usa `components/views` para piezas de navegación y estructura. Mantén la presentación propia de cada pantalla y sus estilos en su carpeta.
- Mantén foco visible, nombres explícitos, etiquetas de formulario y confirmación de las acciones destructivas. Usa el estado semántico de selección, la forma del control y el texto además del color. Los diálogos nativos gestionan el foco modal.
- En la galería, la carga inicial usa esqueletos, la lista vacía comunica el estado y los fallos muestran un mensaje. La paginación conserva el control Cargar más junto a la carga automática. El visor distingue el contenido en procesamiento del contenido disponible y respeta las acciones que la API permite.

La skill de frontend sigue siendo el punto de entrada para el trabajo cotidiano. Esta guía concentra los criterios visuales para que puedan evolucionar en un solo lugar.

## Criterios de acabado visual

- Antes de crear un componente, revisa `components/core`, `components/views` y los componentes de la pantalla. Crea una pieza compartida cuando varias pantallas necesiten el mismo comportamiento o presentación. Mantén su configuración limitada a las variantes que se usan.
- Los campos, selectores, áreas de texto y entradas de archivos nativos comparten tokens de `packages/ui/src/theme.css`. Los formularios pueden usar `InputField` para componer etiqueta, campo y ayuda. Los módulos de pantalla definen su ancho y distribución. Los controles equivalentes conservan borde, radio, foco visible y estados de error y desactivación coherentes.
- Usa enlaces para navegar y botones para actuar. Usa una acción principal por grupo, variantes secundarias para acciones auxiliares y la variante destructiva en la confirmación correspondiente. Indica el progreso con texto y conserva los bloqueos contra solicitudes duplicadas. Los campos y las acciones principales miden 40 px en escritorio y 44 px en pantallas táctiles y móviles; los botones compactos, 34 px.
- Define el ancho según la tarea. Galerías y colecciones usan el espacio disponible. Perfil, Organizar, Etiquetas, Importaciones y los diálogos limitan el ancho para facilitar la lectura. Usa separación entre paneles, agrupación por filas y textos con salto de línea en lugar de comprimir o recortar información.
- El acabado visual forma parte de la aceptación. Comprueba en un navegador real ambos temas, escritorio, tableta y móvil. Recorre teclado y foco, zoom, textos largos, datos vacíos, errores, acción en curso y cierre de diálogos. Mantén las preferencias de movimiento reducido y los patrones de autenticación y confirmación existentes.

## Evidencia del prototipo

Las capturas son de Microsoft Edge con la aplicación de desarrollo conectada a un entorno aislado que contenía 23 imágenes, un vídeo y seis álbumes sintéticos. No se usaron archivos personales.

| Vista                                | Escritorio claro                                               | Escritorio oscuro                                               | Móvil claro                                                     | Móvil oscuro                                                     |
| ------------------------------------ | -------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------- |
| Layout privado, galería y navegación | [Captura](evidence/prototype/fotografias-escritorio-claro.png) | [Captura](evidence/prototype/fotografias-escritorio-oscuro.png) | [Captura](evidence/prototype/fotografias-movil-claro.png)       | [Captura](evidence/prototype/fotografias-movil-oscuro.png)       |
| Álbumes                              | [Captura](evidence/prototype/albumes-escritorio-claro.png)     | [Captura](evidence/prototype/albumes-escritorio-oscuro.png)     | [Captura](evidence/prototype/albumes-movil-claro.png)           | [Captura](evidence/prototype/albumes-movil-oscuro.png)           |
| Visor con información                | [Captura](evidence/prototype/visor-escritorio-claro.png)       | [Captura](evidence/prototype/visor-escritorio-oscuro.png)       | [Captura](evidence/prototype/visor-informacion-movil-claro.png) | [Captura](evidence/prototype/visor-informacion-movil-oscuro.png) |

También se capturaron la [selección de fotos](evidence/prototype/seleccion-escritorio-oscuro.png) y la [reproducción de vídeo en móvil](evidence/prototype/visor-video-movil.png).

La galería se comprobó en ambos temas a 1920 × 1080, 1440 × 900, 1366 × 768, 1024 × 768, 768 × 1024, 430 × 932, 390 × 844 y 360 × 800. No hubo desbordamiento horizontal en estas medidas. La primera miniatura empezó a 176 px en escritorio y tablet y a 166 px en móvil. También se comprobó la selección, el cierre del panel móvil con Escape y la reproducción del MP4. Queda pendiente comprobar otros motores, un dispositivo físico y un lector de pantalla.

## Auditoría visual de la fase 04

Se usaron una cuenta administradora, una familiar, 36 fotos sintéticas, una carpeta, un álbum y una etiqueta. El recorrido incluyó inicio, acceso, registro, panel, perfil y cuentas familiares, Fotografías, Favoritos, Archivo, Papelera, búsqueda, álbumes y carpetas, Etiquetas, Importaciones, Organizar, visor, editores individual y masivo y página no encontrada.

| Vista                             | Antes                                                                                                                   | Después                                                                                                                                                                                            |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Perfil y cuentas                  | Paneles de extremo a extremo sin separación, roles técnicos, sesiones con viñetas y un selector sin tratamiento visual. | Columna centrada, avatar compartido, rol comprensible, sesiones en filas con identificación de la actual y acción remota alineada. El selector usa el mismo tratamiento que los demás formularios. |
| Organizar                         | Enlaces subrayados con contador dentro del texto y poco énfasis en la acción principal.                                 | Continuar en el primer bloque y filas completas con icono, descripción y cantidades alineadas.                                                                                                     |
| Búsqueda, Etiquetas y formularios | Campos de 21 a 41 px según la pantalla. Etiquetas mostraba acciones alineadas con una lista de viñetas.                 | Campos de 44 px y foco consistente. Filtros agrupados, etiquetas en filas y diálogos con espacio entre título, contenido y acciones.                                                               |
| Importaciones                     | Acción de selección del sistema sin el tratamiento del resto de controles.                                              | Selector de archivos integrado y filas separadas para el historial.                                                                                                                                |

Las capturas comparativas de Perfil y Organizar y las de Perfil y Etiquetas en móvil se adjuntaron en el recorrido de navegador. En Chromium se comprobaron Perfil, Organizar y Búsqueda a 1920 × 1080, 1440 × 900, 768 × 1024, 390 × 844 y 360 × 800 en claro y oscuro. El ancho de desplazamiento coincidió con el ancho disponible. A 360 px se verificaron los campos de acceso, registro y los dos editores. Se comprobó un rango de fechas inválido con errores asociados y el cierre de un diálogo con Escape. El restablecimiento de cuentas se comprobó con un doble de la API para validar el error, el estado en curso y la protección de la cuenta administradora. Quedan fuera de esta evidencia el lector de pantalla, el zoom del navegador y los dispositivos físicos.

A 360 × 800 se comprobó Organizar con 100.000 registros sintéticos y recuentos de seis cifras sin desbordamiento horizontal. El contraste medido para texto secundario sobre superficie fue 5,00:1 en claro y 7,44:1 en oscuro. El texto sobre el botón principal alcanzó 5,34:1 y 9,46:1. El borde de los campos contra su fondo alcanzó 3,37:1 y 4,67:1.

El formato, el lint, TypeScript, la compilación web y API y las 121 pruebas de la suite completa pasaron en Docker con PostgreSQL 18. Vite generó el paquete web con una advertencia de tamaño del bloque principal de JavaScript, de aproximadamente 504 kB minificados.

## Aplicación en Fotografías

Todos los módulos de `apps/web` usan los tokens de radio, color, sombra y capa; no quedan colores ni radios literales salvo los círculos (`50%`) y la forma del logotipo. Las confirmaciones usan `ConfirmDialog` en lugar de `window.confirm` (transferencias de archivo, comparación de sugerencias y permisos sin guardar en cuentas familiares), y las listas vacías usan `EmptyState`. Los controles del mapa heredan superficie, radio y sombra del tema sin cambiar su lógica. La barra superior y la navegación inferior usan `--z-header` y los menús desplegables `--z-drawer`.
