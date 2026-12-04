# Procesamiento multimedia en segundo plano

**Estado** — Implementado en la fase 6.

El catálogo encola un trabajo persistente en PostgreSQL. Un worker opcional de Compose usa la misma imagen, la misma base y el mismo volumen privado. Una concesión con vencimiento y el bloqueo de filas permiten reintentar después de una caída y evitan que dos procesos reclamen simultáneamente el mismo trabajo.

FFmpeg ya está disponible para los extractores y puede generar los derivados requeridos. Se reutiliza para miniaturas y vistas previas sin otra dependencia multimedia ni almacén de colas. Se conserva la reproducción directa del MP4. Consulta [procesamiento](../processing.md) para los límites y la regeneración.

La concesión se comprueba de nuevo bajo bloqueo de fila inmediatamente antes de publicar ambos derivados. La preparación y validación de FFmpeg se hace fuera de esa transacción. Si el trabajo fue recuperado por otro proceso o venció la concesión, se descartan sus temporales.
