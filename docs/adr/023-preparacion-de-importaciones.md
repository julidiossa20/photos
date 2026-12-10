# ADR 023 · Preparar y confirmar importaciones web

## Decisión

PostgreSQL guarda la preparación en el trabajo de importación existente. El volumen privado guarda los archivos de trabajo bajo un identificador interno. En ZIP, el manifiesto declara nombre, tamaño e índice de cada parte. La API recibe cada parte en una solicitud propia, registra su SHA-256 y verifica los bytes antes de analizar y confirmar.

La revisión produce una huella del inventario y los JSON leídos. Al confirmar, la API comprueba esa huella y guarda los destinos en la misma transacción que inicia el trabajo. Solo crea carpetas o álbumes cuando la persona lo elige. Los nombres en conflicto requieren elegir otro destino. El bloqueo existente coordina envíos, análisis y procesamiento tras un reinicio.

## Conservación

La preparación tiene un periodo inicial de 48 horas. Las reservas se acotan a 20 preparaciones por cuenta, 128 GiB por cuenta y 256 GiB para el volumen. Cada solicitud también comprueba el espacio real disponible. Las reservas de insumos que siguen pendientes se conservan. La limpieza automática exige que el procesamiento haya terminado, que la API tenga el bloqueo del trabajo y que todas las entradas tengan sus originales confirmados. Antes de retirar la preparación, la API vuelve a comprobar tamaño y SHA-256. Los ZIP con entradas incompatibles, auxiliares o pendientes permanecen disponibles para revisión.

La cola local de Android sigue usando envíos individuales para admitir recuperación sin conexión. El historial web separa la conservación del original de las incidencias al organizarlo.
