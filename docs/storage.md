# Almacenamiento multimedia

Diseño de fase 0 para el futuro motor de almacenamiento. Véase el [ADR 013](adr/013-almacenamiento-multimedia.md).

## Directorio privado

La API recibirá una raíz persistente y configurable fuera del repositorio. Podrá ser un volumen Docker o un directorio dedicado montado en el contenedor. Nginx carecerá de acceso directo al volumen. La API solo entregará archivos después de comprobar sesión y propiedad en la fase de catálogo.

| Clave relativa                                  | Contenido                                                     |
| ----------------------------------------------- | ------------------------------------------------------------- |
| `originals/<library-id>/<hash-prefix>/<sha256>` | Original inmutable. El prefijo se deriva del hash.            |
| `metadata/<library-id>/<media-id>.json`         | Representación portable del catálogo.                         |
| `sources/<library-id>/<import-id>/`             | JSON de origen y referencias privadas a las entradas.         |
| `derivatives/`                                  | Miniaturas, vistas previas y versiones de vídeo regenerables. |
| `imports/`, `temporary/`                        | Insumos preparados y temporales de trabajo.                   |

PostgreSQL guardará claves relativas. Los segmentos físicos se derivarán de identificadores internos validados. El nombre y la ruta originales se conservarán como datos de procedencia. Los directorios se materializarán al incorporar sus flujos.

## Escritura e integridad

1. Verificar que la raíz configurada esté inicializada, identificada con un marcador de instalación y disponible para el usuario de la API. Una raíz ausente, vacía por montaje omitido o con identidad inesperada deberá producir un error explícito. Para un bind mount, evitar la creación implícita de la ruta del anfitrión.
2. Escribir un temporal exclusivo en el mismo sistema de archivos. Contar bytes, comprobar el tamaño esperado si existe, detectar la firma inicial del formato y calcular SHA-256 por flujo. La firma permite seleccionar el formato. Las comprobaciones de integridad estructural tienen su propio alcance.
3. Publicar atómicamente de forma exclusiva, con una operación que falle si el destino existe. Una opción a validar es crear un enlace duro desde el temporal completo y retirar el temporal. Un renombrado que pueda reemplazar el destino queda fuera del diseño. Si otro proceso ganó la publicación, comprobar que el objeto existente sea regular y corresponda al original esperado antes de reutilizarlo.
4. Ante interrupción, falta de permisos o espacio, conservar los originales publicados y limpiar solo los temporales propios. Validar claves y rechazar enlaces simbólicos en rutas de trabajo. Proteger los directorios frente a escritura por otros usuarios del sistema. Los medios que no soporten la publicación exclusiva deberán fallar de forma explícita.

La publicación atómica evita que un lector vea un original incompleto. La persistencia ante pérdida de energía requiere validar también la sincronización del archivo y del directorio en el sistema de archivos soportado.

## Deduplicación y recuperación

La deduplicación inicial compara bytes por SHA-256 dentro de una biblioteca. El **original físico** puede alimentar un **elemento de catálogo** con varias **apariciones de origen** y **membresías de álbum**. Al reutilizar el original se conservan nombres, rutas y metadatos de cada aparición. Las ráfagas, ediciones y archivos similares con bytes distintos conservan sus propios originales.

Publicar el archivo y confirmar el catálogo son operaciones separadas. A partir de la fase 3, después de publicar el original, una transacción registrará sus referencias y el trabajo pendiente de exportar su JSON. Un reintento reutilizará el original verificado. La reconciliación detectará filas sin archivo, originales sin referencia y JSON desactualizados. La limpieza de originales requerirá verificar referencias y aplicar una política aprobada.

El respaldo inicial debe cubrir el volumen privado y el [respaldo PostgreSQL](database.md#respaldo-y-restauración). Capturar un estado coherente, por ejemplo pausando escrituras durante una copia coordinada. Restaurar en un entorno separado y comprobar referencias, tamaños, hashes y relaciones. Los JSON individuales simplifican la recuperación de metadatos. Para recuperar usuarios y álbumes se requiere el catálogo o un manifiesto que preserve sus relaciones.
