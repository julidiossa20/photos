# Fase 09 · Almacenamiento y conservación

## Alcance

Consulta la fase 09 en el [plan maestro](master-plan.md#5-plan-maestro-aprobado). Sus requisitos se detallarán en esta ficha cuando se autorice su diseño.

## Exportación portable de la jerarquía

El formato portable v1 conserva álbumes y sus membresías como una colección plana. La recuperación de carpetas virtuales requiere la [copia coordinada de PostgreSQL y el volumen](../backup.md).

En esta fase se resolverá la exportación de carpetas, relaciones padre-hijo y ubicación de álbumes. El diseño deberá preservar la lectura del formato v1, validar las referencias del manifiesto y comprobar una restauración con una jerarquía sintética y un original asociado a varios álbumes. La descarga de álbumes completos también se evaluará aquí.

La exportación v1 conserva las fechas parciales en el JSON de metadatos. Las etiquetas, sus asociaciones y el historial de edición requieren la copia coordinada. El formato portable de estas relaciones se resolverá en esta fase.

## Seguimiento

Pendiente. La [tabla de progreso](progress.md) registra el inicio, las evidencias, las aprobaciones y la publicación cuando existan.
