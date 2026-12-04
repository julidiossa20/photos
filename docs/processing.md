# Procesamiento multimedia

Cada elemento de catálogo encola un trabajo persistente en PostgreSQL. Un proceso separado reclama el siguiente trabajo con bloqueo de filas, genera una miniatura JPEG de hasta 320 px y una vista previa de hasta 1280 px. Para MP4 ambos son imágenes del vídeo. La reproducción usa el original compatible.

El worker ejecuta FFmpeg sin shell, con entrada local y límites de memoria, tiempo, procesos concurrentes y salida. Aplica la orientación EXIF a las fotos y la rotación del contenedor a los vídeos. Cada derivado se valida y publica mediante un temporal. Los originales permanecen inmutables. La API solo entrega derivados al propietario y cuando el trabajo está listo.

La miniatura y la vista previa se preparan antes de actualizar la fila del trabajo. El worker comprueba el identificador y la vigencia de su concesión bajo bloqueo de fila antes de publicar. Si falla la publicación o se interrumpe antes del commit, el estado no pasa a listo y otro intento puede regenerar los derivados.

## Ejecutar y recuperar

Con el [volumen inicializado](storage.md#activación-y-comprobación), activa el perfil de procesamiento. El valor `PROCESSING_CONCURRENCY` acepta de uno a cuatro trabajos simultáneos y por defecto es uno.

```sh
docker compose --profile processing up -d --build --wait worker
docker compose --profile processing logs -f worker
```

Si usas un bind mount dedicado, configura la misma raíz para `api` y `worker`. El worker puede recuperar una concesión vencida y reintenta hasta tres veces con espera creciente. Los fallos finales se pueden volver a encolar o regenerar manualmente con la CLI.

```sh
docker compose run --rm --no-deps api node apps/api/dist/modules/processing/cli.js retry <owner-uuid> <media-uuid>
```

La fase 6 reutiliza FFmpeg para ambos tipos de medio. Sharp y la transcodificación de originales quedan pendientes de una necesidad de códec o de rendimiento comprobada.

## Fotos similares

El worker calcula una huella visual de 64 bits a partir de la miniatura orientada y PostgreSQL compara las huellas de la misma biblioteca. El visor devuelve hasta 20 coincidencias con una distancia máxima de seis bits. Si ambas capturas tienen una fecha conocida y están separadas por hasta tres segundos, marca la coincidencia como posible ráfaga. Dos imágenes con patrones visuales sencillos pueden coincidir aunque sean distintas.

Los originales existentes adquieren su huella al regenerar derivados con `processing retry <propietario> <id>`. El cálculo es local y no necesita modelos, datos biométricos ni servicios externos.
