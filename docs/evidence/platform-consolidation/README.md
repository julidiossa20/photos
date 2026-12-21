# Consolidación visual y privacidad de Home

Las imágenes anteriores corresponden a la revisión `e747fab`. Las capturas posteriores se tomaron con Chromium, cuentas y datos de prueba en una instalación aislada.

| Vista                      | Antes                                                           | Después                           |
| -------------------------- | --------------------------------------------------------------- | --------------------------------- |
| Portal familiar            | [Portal](../platform-redesign/portal-despues.png)               | [Portal y recursos](portal.png)   |
| Biblioteca de Photos       | [Galería](../platform-redesign/photos-escritorio.png)           | [Galería](photos.png)             |
| Explorador de Documents    | [Explorador](../platform-redesign/documents-escritorio.png)     | [Explorador](documents.png)       |
| Inicio de Home             | [Inicio anterior](../platform-redesign/home-movil.png)          | [Inicio en móvil](home-movil.png) |
| Ingredientes de una receta | [Formulario anterior](../platform-redesign/recetas-despues.png) | [Ayuda abierta](receta.png)       |

También se documentan el [inicio en escritorio](home.png) y la [vista financiera con importes ocultos](privacidad.png). El menú y la biblioteca incluyen ilustraciones generadas como datos de prueba.

El recorrido específico de privacidad comprueba los filtros, el DOM y el árbol de accesibilidad, la inicialización, la edición de movimientos, la ausencia de gráficos, el aviso y contenido del CSV, la sesión y la representación. Se ejecuta con Node y Chromium en una instalación sintética de loopback. [Prueba de navegador](../../../apps/home-web/tests/privacy.mjs)

La revisión adaptable recorrió 45 rutas en Chromium a 320, 390, 768, 1024, 1440 y 1920 píxeles, en claro y oscuro. Las comprobaciones de desbordamiento horizontal y errores de página terminaron sin incidencias. La suite con PostgreSQL pasó 174 pruebas.

El recorrido funcional de las cuatro aplicaciones pasó en Vite, Docker y una instancia aislada con configuración de producción y HTTPS. Incluyó la sesión compartida, la ayuda global, operaciones de Photos y Documents, recetas, compras y finanzas. En Vite se verificaron las cuatro conexiones HMR y un cambio temporal de CSS compartido. [Recorrido funcional](../../../apps/documents-web/tests/browser-smoke.mjs)

La revisión de teclado y del árbol de accesibilidad se realizó en Chromium. Quedan fuera de esta evidencia los lectores de pantalla nativos, los dispositivos físicos y la publicación.
