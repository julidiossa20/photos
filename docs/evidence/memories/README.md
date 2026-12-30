# Recuerdos y revisión · Evidencias locales

Se usaron PostgreSQL del perfil de pruebas, una biblioteca efímera y dos imágenes PNG de colores planos con el mismo nombre. Las imágenes permiten comprobar qué archivo está seleccionado incluso cuando coinciden los nombres. Los ejemplos no miden la precisión de las recomendaciones en fotografías reales.

| Recorrido                | Escritorio                      | Móvil                         |
| ------------------------ | ------------------------------- | ----------------------------- |
| Reproducción             | [1440](biblioteca-1440.png)     | [390](biblioteca-390.png)     |
| Programación y selección | [1440](presentaciones-1440.png) | [390](presentaciones-390.png) |
| Organización             | [1440](organizar-1440.png)      | [390](organizar-390.png)      |
| Comparación              | [1440](comparar-1440.png)       | [390](comparar-390.png)       |

En tema claro se revisaron las [sugerencias de días normales](dias-normales-360.png) y el [centro de organización](organizar-360-claro.png) a 360 px. El criterio general devolvió dos fotos. Al desactivar la presentación especial, la biblioteca volvió a mostrar las dos fotos autorizadas de la cuenta de prueba.

En Chromium se abrió una presentación, se eligieron dos fotos, se aceptó el aviso y se comprobó su reproducción en la biblioteca. Pausa, siguiente y flecha izquierda cambiaron el contador de 1 a 2 y de vuelta a 1. En Organizar se comprobó la selección inicial vacía, la cancelación del aviso de Papelera y la persistencia de la revisión al recargar.

La [matriz de anchos](responsive.json) registra la ruta, el encabezado, el tema solicitado y efectivo, el ancho de ventana y el ancho desplazable. Se recorrieron 15 rutas a 320, 360, 390, 430, 768 y 1440 píxeles en ambos temas. Las 180 mediciones caben en la ventana. Este control mide el documento. Los menús, el teclado virtual y los diálogos requieren además revisión interactiva.

Las pruebas usan una instancia de Express con la base del perfil de pruebas de Compose. La navegación web se conectó a esa misma instancia desde Playwright mediante un adaptador de transporte local. Los datos y las decisiones proceden de la API. El ensayo no mide tiempos de acceso al servidor privado.

## Comprobaciones

- `npm run test:quick` en la raíz y perfil de pruebas de Compose para los archivos de catálogo, HTTP, consolidación familiar y presentaciones. Se verifican el acceso temporal a la vista previa, la denegación del original y de un segundo identificador, la desactivación, los criterios de selección y los límites horarios.
- `npm run typecheck`, `npm run build:web` y `npm run check:biome-wasm`. La compilación de la biblioteca de ayuda toma los artículos de la guía.
- La evaluación manual de una foto sigue siendo necesaria. Las sugerencias se calculan por página. No se realizó una prueba de carga con una colección familiar de gran tamaño ni una prueba en Android físico.
