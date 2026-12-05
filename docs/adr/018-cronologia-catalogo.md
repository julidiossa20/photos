# Cronología por fecha de captura efectiva

**Estado** — Implementado en develop, pendiente de aprobación de la fase 01.

## Contexto

El catálogo paginado usa `sort_at` e identificador. `sort_at` puede contener la fecha de importación cuando falta el instante de captura. La navegación por mes debe respetar el calendario local si está disponible y consultar directamente el destino, incluso con fechas antiguas y periodos discontinuos.

## Decisión

`GET /media/timeline` agrega los meses, sus cantidades y una referencia de portada disponible usando una consulta del catálogo del propietario. Respeta las mismas exclusiones de papelera y archivo de la galería. La vista anual suma los meses y elige una portada entre las disponibles, usando el mismo resumen.

`GET /media` conserva su contrato anterior. Con `timeline` se aplica el calendario de captura y, cuando se pagina, se añade la fecha efectiva al cursor. `timeline=all` incluye también el mes en el cursor. El orden usa fecha local si existe, instante como alternativa y `sort_at` e identificador estable para desempatar. El grupo sin fecha se mantiene separado.

La migración `1760000012000` añade un índice parcial por propietario, mes efectivo, hora efectiva y claves existentes de desempate. El ensayo con 100.000 filas justificó una clave para el salto directo y la primera página. Su reversión elimina el índice. La creación del índice dentro de la migración bloquea las escrituras sobre la tabla durante su construcción, así que debe aplicarse bajo el procedimiento habitual de mantenimiento. El servidor privado queda fuera de esta fase.

## Consecuencias

Las portadas usan el acceso autenticado a miniaturas existente. Los cambios de fechas y visibilidad se reflejan en la siguiente consulta. Se conserva PostgreSQL como fuente de verdad y la cronología se habilita inicialmente en Fotografías. La [evidencia y las mediciones](../evolution/phase-01-timeline.md#resultados-de-la-fase) delimitan lo verificado.
