# Rediseño de Photos

Se usaron imágenes sintéticas de diferentes proporciones en una biblioteca aislada. Las barras de color permiten comprobar el recorte y la orientación.

- Biblioteca en [320 px](library-320.png), [390 px](library-390.png) y [1440 px](library-1440.png).
- [Presentación ampliada](large.png), [álbumes](albums.png) y [organización](organize.png).

En Chromium con Vite se comprobó la pausa, el cambio de foto, la tira de miniaturas, su persistencia al recargar, la pantalla completa y la ocultación de controles. Se revisó la biblioteca clara entre 320 y 1920 px y se recorrieron vistas secundarias en tema oscuro.

Vitest con dos procesos en Docker y PostgreSQL de pruebas completó 185 pruebas en 31 archivos. Se comprobó el acceso a miniaturas de la presentación y la pérdida de acceso al retirar la autorización.

Quedan pendientes la ejecución de la compilación de producción en Docker, la comprobación completa del tema del sistema y los gestos en dispositivos físicos.
