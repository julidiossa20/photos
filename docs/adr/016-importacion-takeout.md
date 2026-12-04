# Lectura incremental de Google Takeout

**Estado** — Implementado en la fase 4.

La API usa yauzl 3.4 para recorrer ZIP64 con acceso aleatorio y abrir entradas por flujo. La dependencia es JavaScript, con licencia MIT y tipado de desarrollo. Reutiliza límites y CRC de Node. Evita mantener un lector ZIP propio o depender de un ejecutable del anfitrión.

Separar el inventario de la escritura. Un lote persistido identifica al propietario, el conjunto de fuentes y el progreso por entrada. El original y el registro de catálogo se publican mediante los motores existentes. Reintentar una misma entrada usa la misma clave de procedencia. La [guía de importación](../imports.md) describe límites y recuperación.

La selección de carpetas en web usa el formulario multipart nativo del navegador y Formidable 3.5.4 en la API. El parser ya estaba fijado como dependencia indirecta de pruebas. Es compatible con Node 24, usa licencia MIT y aplica límites durante la recepción hacia archivos temporales. Las rutas aportadas por el navegador se validan y se usan solo como nombres lógicos. Se reutilizan el inventario, la normalización y el catálogo existentes.

La API conserva el historial, el origen lógico, los errores y la cancelación en PostgreSQL. Guarda las cargas completas en el volumen multimedia con un manifiesto duradero. Un bloqueo consultivo serializa los trabajos web y permite detectar cuando el proceso que los atendía ya no tiene la conexión. Un reintento conserva el identificador, la huella de las fuentes y las entradas confirmadas.
