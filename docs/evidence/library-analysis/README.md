# Photos · Revisión de presentación y organización

En Chromium sin interfaz gráfica se usó la aplicación de desarrollo y una instancia de Express conectada a PostgreSQL de pruebas mediante un adaptador local para Playwright. Se procesaron dos originales PNG sintéticos del mismo nombre y distinto contenido. No se conectó la biblioteca familiar.

| Pantalla    | Claro, 360 px                    | Oscuro, 390 px                   | Oscuro, 1440 px                   |
| ----------- | -------------------------------- | -------------------------------- | --------------------------------- |
| Editor      | [Selección](editor-360.png)      | [Selección](editor-390.png)      | [Selección](editor-1440.png)      |
| Comparación | [Archivos](comparacion-360.png)  | [Archivos](comparacion-390.png)  | [Archivos](comparacion-1440.png)  |
| Fotografías | [Biblioteca](biblioteca-360.png) | [Biblioteca](biblioteca-390.png) | [Biblioteca](biblioteca-1440.png) |

## Interacciones comprobadas

Los [primeros 24 registros](controles.json) y los [12 restantes](controles-2.json) corresponden a 320, 360, 390, 430, 768 y 1440 px, en claro y oscuro. Se abrió el editor, se introdujo un nombre, se eligió la recurrencia anual y se usaron las pestañas de biblioteca, selección y sugerencias. En la comparación se eligió una foto, se canceló el aviso de Papelera y se desmarcó la casilla. Se interactuó con pausa y botones de navegación. Una primera pasada alcanzó el límite de solicitudes. Las cuatro combinaciones pendientes se repitieron después y se conservaron una sola vez. Las 36 mediciones encajan y el tema efectivo coincide con el solicitado.

En [reproducción](reproduccion.json) se accionaron flechas de teclado, eventos táctiles, pantalla completa, el selector de cabecera y el menú Más cuando estaba visible. Las doce combinaciones cambiaron el contador y abrieron pantalla completa. Una foto blanca y otra azul permiten distinguirlas sin usar datos privados. Las imágenes de un píxel no sirven para evaluar la exactitud de la detección en fotografías reales.

## Pruebas de catálogo

El caso PostgreSQL usa 204 registros sintéticos. Los números 1, 201 y 203 se conectan por huellas perceptuales. La prueba cambia una huella y vuelve a procesarla. Registra la revisión de un grupo y comprueba su independencia de las ráfagas y versiones. Envía un elemento al estado de papelera en el catálogo de prueba, comprueba los dos miembros restantes, lo restaura y verifica la decisión anterior. Una foto y un vídeo tienen dos orígenes cada uno. Se comprueba que permanecen los 204 registros.

La suite verifica además los criterios de programación y la selección por rol. Al cambiar las fotos aprobadas, vencer el intervalo o desactivar la presentación, las peticiones de vistas previas anteriores devuelven 404. La comprobación de permisos cubre la ruta del original y la miniatura ordinaria.

## Límites de la validación

Las pruebas cubren una galería que supera el límite anterior y el procesamiento incremental. No estiman tiempos para colecciones de producción ni certifican dispositivos físicos. El tamaño global del grafo depende de las coincidencias. Una biblioteca de imágenes casi idénticas puede requerir más tiempo y memoria que una colección heterogénea.
