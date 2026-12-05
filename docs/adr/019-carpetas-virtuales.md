# Carpetas virtuales mediante referencias al padre

**Estado** — Implementado en develop, pendiente de aprobación de la fase 02.

## Contexto

Un álbum ya agrupa medios mediante `album_media`. La sección necesita navegar una jerarquía y mover colecciones sin reorganizar los originales. Las carpetas y los álbumes deben respetar la propiedad existente y conservar referencias al compartir un archivo entre varios álbumes.

## Decisión

`album_folders` guarda una fila por carpeta con propietario, padre opcional, nombre, descripción y fechas. `albums.folder_id` también es opcional. Las claves foráneas compuestas validan que el propietario de una carpeta corresponda al de su padre y al de sus álbumes. Un índice único por propietario, padre y nombre sin distinción de mayúsculas protege el nombre de carpetas hermanas. Los álbumes admiten nombres iguales para conservar el comportamiento previo.

Las operaciones que cambian la organización toman un bloqueo transaccional por propietario. Bajo el bloqueo se comprueban antecesores, altura de la rama y referencias antes de mover. El límite es 12 niveles. Un movimiento con hasta 100 selecciones se confirma en conjunto. Retirar una carpeta que contiene elementos requiere escoger un destino y traslada sus hijos directos en la misma transacción.

Se pagina la lista conjunta antes de calcular cantidades y portadas. Los antecesores de una página de búsqueda se resuelven en conjunto. La portada automática elige la miniatura disponible más reciente mediante `sort_at` e ID. Una portada manual válida tiene prioridad y queda registrada en `cover_id`.

## Consecuencias

La migración `1760000013000` conserva la biblioteca existente y deja sus álbumes en la raíz. Los álbumes anteriores reciben la fecha de la migración porque el esquema previo carecía de fechas de creación y modificación. La copia coordinada de PostgreSQL y del volumen conserva la jerarquía. El formato portable v1 exporta la información de álbumes y sus membresías sin la jerarquía virtual. La [ficha de fase](../evolution/phase-02-folders-albums.md#resultados-de-la-fase) registra las pruebas, el procedimiento de recuperación y las limitaciones.
