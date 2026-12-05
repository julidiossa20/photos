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

## Evidencia del prototipo

Las capturas son de Microsoft Edge con la aplicación de desarrollo conectada a un entorno aislado que contenía 23 imágenes, un vídeo y seis álbumes sintéticos. No se usaron archivos personales.

| Vista                                | Escritorio claro                                               | Escritorio oscuro                                               | Móvil claro                                                     | Móvil oscuro                                                     |
| ------------------------------------ | -------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------- |
| Layout privado, galería y navegación | [Captura](evidence/prototype/fotografias-escritorio-claro.png) | [Captura](evidence/prototype/fotografias-escritorio-oscuro.png) | [Captura](evidence/prototype/fotografias-movil-claro.png)       | [Captura](evidence/prototype/fotografias-movil-oscuro.png)       |
| Álbumes                              | [Captura](evidence/prototype/albumes-escritorio-claro.png)     | [Captura](evidence/prototype/albumes-escritorio-oscuro.png)     | [Captura](evidence/prototype/albumes-movil-claro.png)           | [Captura](evidence/prototype/albumes-movil-oscuro.png)           |
| Visor con información                | [Captura](evidence/prototype/visor-escritorio-claro.png)       | [Captura](evidence/prototype/visor-escritorio-oscuro.png)       | [Captura](evidence/prototype/visor-informacion-movil-claro.png) | [Captura](evidence/prototype/visor-informacion-movil-oscuro.png) |

También se capturaron la [selección de fotos](evidence/prototype/seleccion-escritorio-oscuro.png) y la [reproducción de vídeo en móvil](evidence/prototype/visor-video-movil.png).

La galería se comprobó en ambos temas a 1920 × 1080, 1440 × 900, 1366 × 768, 1024 × 768, 768 × 1024, 430 × 932, 390 × 844 y 360 × 800. No hubo desbordamiento horizontal en estas medidas. La primera miniatura empezó a 176 px en escritorio y tablet y a 166 px en móvil. También se comprobó la selección, el cierre del panel móvil con Escape y la reproducción del MP4. Queda pendiente comprobar otros motores, un dispositivo físico y un lector de pantalla.
