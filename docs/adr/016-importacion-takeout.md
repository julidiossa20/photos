# Lectura incremental de Google Takeout

**Estado** — Implementado en la fase 4.

La API usa yauzl 3.4 para recorrer ZIP64 con acceso aleatorio y abrir entradas por flujo. La dependencia es JavaScript, con licencia MIT y tipado de desarrollo. Reutiliza límites y CRC de Node. Evita mantener un lector ZIP propio o depender de un ejecutable del anfitrión.

Separar el inventario de la escritura. Un lote persistido identifica al propietario, el conjunto de fuentes y el progreso por entrada. El original y el registro de catálogo se publican mediante los motores existentes. Reintentar una misma entrada usa la misma clave de procedencia. La [guía de importación](../imports.md) describe límites y recuperación.
