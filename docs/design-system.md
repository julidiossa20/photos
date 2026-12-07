# Sistema de diseño de Photos Web

El diseño de la estructura privada, Fotografías, Álbumes, el visor con información y la navegación móvil está aprobado como base de v0.1.0. Las mejoras funcionales conservan la identidad y los patrones existentes. La consolidación añade estados y acciones de recuperación en [Importaciones](evolution/phase-00-consolidation.md#evidencias-y-validación).

## Identidad y tokens

El verde identifica la marca, las acciones principales y la selección. Los fondos neutros dejan que las imágenes destaquen. El símbolo de Photos es una fotografía con esquinas redondeadas. Se reutiliza en la cabecera y el favicon.

| Uso                     | Token                  | Claro     | Oscuro    |
| ----------------------- | ---------------------- | --------- | --------- |
| Fondo de la aplicación  | `--background`         | `#f7f9f8` | `#101714` |
| Superficie              | `--surface`            | `#ffffff` | `#19231f` |
| Superficie secundaria   | `--surface-secondary`  | `#f0f4f2` | `#202d27` |
| Texto principal         | `--text-primary`       | `#182522` | `#e8f0ec` |
| Texto secundario        | `--text-secondary`     | `#63736c` | `#a3b4ac` |
| Borde                   | `--border`             | `#e0e7e3` | `#303e37` |
| Acción principal y foco | `--primary`, `--focus` | `#28785d` | `#8dd5b5` |
| Fondo de selección      | `--primary-subtle`     | `#e1eee7` | `#253e33` |
| Texto sobre selección   | `--on-primary-subtle`  | `#20664e` | `#8dd5b5` |
| Fondo del visor         | `--viewer-background`  | `#0b0f0d` | `#0b0f0d` |

Los valores se definen en `apps/web/src/styles/global.css`. Los tokens de éxito, advertencia y error acompañan mensajes de texto. Para el texto de navegación activa se usa un verde más oscuro en tema claro para alcanzar 4,5:1 sobre el fondo de selección. La preferencia inicial sigue el dispositivo. El menú de cuenta permite elegir Sistema, Claro u Oscuro y guarda la preferencia en el navegador.

La tipografía es la del sistema, con una base de 14 px, títulos de página de 24 px y encabezados de mes de 16 px. Los espacios siguen pasos de 4 px. Las miniaturas usan una separación de 4 px, los controles se agrupan con 8–12 px y el contenido de escritorio usa un margen lateral de 24 px. Los radios base son 8 y 12 px. `Icon` reúne los iconos de línea y `IconButton` aporta el nombre accesible y un área de interacción de 44 px.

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
- Los campos, selectores, áreas de texto y entradas de archivos nativos comparten tokens en `global.css`. Los formularios pueden usar `InputField` para componer etiqueta, campo y ayuda. Los módulos de pantalla definen su ancho y distribución. Los controles equivalentes conservan borde, radio, foco visible y estados de error y desactivación coherentes.
- Usa enlaces para navegar y botones para actuar. Usa una acción principal por grupo, variantes secundarias para acciones auxiliares y la variante destructiva en la confirmación correspondiente. Indica el progreso con texto y conserva los bloqueos contra solicitudes duplicadas. Las acciones principales y los campos tienen una altura mínima de 44 px.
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
