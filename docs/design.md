# Propuesta visual de Photos Web

El [sistema de diseño y prototipo navegable](design-system.md) recoge la especificación visual vigente y sus capturas. Esta página conserva la auditoría y la propuesta inicial.

**Estado** — Propuesta para aprobación. Las capturas y el esquema usan medios sintéticos. El esquema ilustra la composición y los temas.

![Propuesta de galería en escritorio y móvil](evidence/stability/propuesta-biblioteca.png)

## Auditoría en navegador

Se ejecutó la aplicación de desarrollo con Vite y un Compose aislado. Microsoft Edge 158 mostró 12 PNG y un MP4, agrupados en dos meses y un elemento sin fecha, con un álbum de cuatro elementos. Se probaron tres tamaños, ambos temas, el salto al contenido con teclado y la reproducción móvil. El navegador no registró excepciones de JavaScript. Las respuestas HTTP 401 observadas correspondieron a la comprobación de sesión y renovación antes de iniciar sesión.

| Vista observada                                                                                                                 | Hallazgo                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Biblioteca en escritorio, 1440 × 900](evidence/stability/actual-biblioteca-escritorio.png)                                     | La primera miniatura empezó a 973 px. La subida, la búsqueda y la navegación ocupan toda la primera pantalla.                                                               |
| [Biblioteca móvil, 390 × 844](evidence/stability/actual-biblioteca-movil.png)                                                   | La primera miniatura empezó a 1020 px. La navegación global y los formularios obligan a desplazar antes de ver fotos.                                                       |
| [Visor en tablet, 820 × 1180](evidence/stability/actual-visor-tablet.png)                                                       | Los paneles laterales compiten por espacio. La fecha y las dimensiones se parten en varias líneas y la procedencia se presenta como `USER`.                                 |
| [Álbumes en tablet](evidence/stability/actual-albumes-tablet.png)                                                               | El formulario de creación precede al listado. Una tarjeta estrecha parte el título y las acciones.                                                                          |
| [Acceso móvil](evidence/stability/actual-acceso-movil.png) e [importaciones](evidence/stability/actual-importaciones-movil.png) | Los campos visibles de la galería estaban etiquetados y el enlace de salto recibió el foco. La importación necesita acercar el estado y el historial a la acción principal. |

Las pantallas observadas no tuvieron desbordamiento horizontal. El MP4 de dos segundos avanzó en el visor móvil con controles nativos. Se revisó un solo motor de navegador y no se usó un lector de pantalla ni un dispositivo físico en este ensayo.

## Identidad y sistema visual

La galería ocupa el ancho disponible. Las superficies cálidas y el acento verde identifican navegación, selección y acciones primarias. El tema oscuro usa superficies verde carbón para darle protagonismo al contenido. La tipografía del sistema conserva la configuración del dispositivo y evita cargar fuentes externas.

| Token              | Claro     | Oscuro    |
| ------------------ | --------- | --------- |
| Fondo principal    | `#FAF9F5` | `#141D1B` |
| Superficie         | `#FFFFFF` | `#1D2925` |
| Texto principal    | `#17241E` | `#EDF5F0` |
| Texto secundario   | `#455951` | `#BACCC3` |
| Acento y foco      | `#255B48` | `#A2DEC6` |
| Texto sobre acento | `#FFFFFF` | `#132D23` |
| Separador          | `#D5DFD6` | `#40534A` |

Los pares propuestos de texto principal, secundario y acción llegan respectivamente a 15,25:1, 7,12:1 y 7,87:1 en claro, y a 15,49:1, 10,25:1 y 9,67:1 en oscuro. Son cálculos para esos pares de color. La accesibilidad se verificará también sobre focos, bordes y estados interactivos de la interfaz terminada. [WCAG 2.2](https://www.w3.org/TR/2023/REC-WCAG22-20231005/)

- Tipografía base de 16 px y títulos de 24 a 32 px. Espaciado de 4, 8, 12, 16, 24 y 32 px.
- Miniaturas con radio de 6 px, controles de 8 px y superficies de 12 px. Las sombras se reservan para diálogos y menús.
- Iconos de trazo uniforme con nombre accesible. Las acciones principales conservan una etiqueta visible. Selección, error, foco y deshabilitado tienen una señal adicional al color.

## Composición por pantalla

| Área                   | Dirección propuesta                                                                                                                                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Navegación             | Layouts público, de acceso y privado. Barra lateral compacta y cabecera de búsqueda en escritorio, navegación reducida en tablet y pestañas Fotos, Álbumes, Buscar y Más en móvil. Administración según el rol actual.                                        |
| Galería                | Cronología mensual inmediatamente visible. Los elementos con fecha desconocida tienen su propio grupo. Miniaturas progresivas, duración del vídeo y acciones contextuales al seleccionar. Regreso desde el visor con filtros, posición y foco.                |
| Visor                  | La imagen o el vídeo ocupa el área principal. La barra agrupa cerrar, navegar, favorito, álbum, descarga y más acciones. El panel de información se puede abrir en escritorio y se adapta a un panel inferior en móvil. Controles de vídeo nativos y teclado. |
| Álbumes                | Portadas y listados primero. Crear, editar y añadir contenido se abren a demanda. Cada tarjeta reserva espacio para título, recuento y acciones.                                                                                                              |
| Búsqueda               | Búsqueda textual y filtros existentes de tipo, fechas, favoritos, GPS disponible, cámara y dispositivo. Filtros activos visibles y una acción para limpiar.                                                                                                   |
| Importaciones y perfil | Entrada **Importar** para archivos o carpeta Takeout. Presenta progreso, historial y errores por archivo del bloque A con reintento y cancelación según disponibilidad. Las cuentas y sesiones quedan en Perfil.                                              |

La cronología aprovecha la navegación por fecha de Apple Photos, los flujos de álbumes toman como referencia la organización de Google Fotos y los filtros se inspiran en la agrupación de Immich. [Apple Photos](https://support.apple.com/en-az/guide/iphone/iph0ea0234e0/ios) · [Google Fotos](https://support.google.com/photos/answer/6128849?co=GENIE.Platform%3DAndroid&hl=en-GB) · [Immich](https://docs.immich.app/features/searching/)

## Implementación después de la aprobación

Reutilizar `Button`, `InputField`, `Panel`, `Feedback`, `PageHeading` y la base de `MediaCard`. Introducir botón de icono, diálogo y progreso donde haya consumidores claros. Mantener el cliente Fetch y los estilos nativos. Separar navegación, selección, catálogo y presentación de la biblioteca. La carga incremental parte de la paginación existente. Las mediciones en navegador decidirán si hace falta virtualizar.

Comprobar 320, 390, 820 y 1440 px, ambos temas, controles de 44 px cuando sea viable, foco visible, teclado y Escape, devolución del foco en diálogos, reducción de movimiento, estados de red, zoom y barras inferiores sin ocultar el foco. Revisar también el reproductor, las descargas y la sesión expirada. La aprobación solicitada cubre esta dirección visual y de navegación.
