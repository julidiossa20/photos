# Fase 09 · Almacenamiento y conservación

Versión objetivo `v0.10.0`. **Almacenamiento → Archivos más grandes → Verificar SHA-256**. La sección muestra el espacio de fotografías, vídeos, originales y derivados. Papelera conserva su flujo de restauración. El inventario de mantenimiento comprueba por flujo los originales y registra los huérfanos en modo de lectura.

## Exportación y recuperación

El portable v1 amplía el catálogo con carpetas, jerarquía, álbumes, etiquetas, asociaciones, historial, agrupaciones y reglas inteligentes. El verificador admite el v1 anterior. La restauración requiere una cuenta vacía en una instancia aislada y un respaldo fuera del volumen principal. Los bytes se copian por flujo y los derivados vuelven a generarse. La recuperación de cuentas y de la instalación completa sigue usando PostgreSQL y el volumen coordinados. [Guía técnica](../backup.md).

## Evaluación de la descarga de álbumes

La selección de la galería permite descargar originales. Queda diferido un ZIP por álbum. Para bibliotecas grandes se debe comprobar ZIP64, nombres repetidos, autorización de cada archivo y la finalización de la descarga con un conjunto paginado de coincidencias. [Correcciones diferidas](pending-fixes.md).

## Validación focalizada

- Dos casos con PostgreSQL 18 verificaron SHA-256, aislamiento de la cuenta, Papelera, inventario de huérfanos y restauración en otra base y otro volumen.
- La restauración sintética comprobó dos originales, un JSON de procedencia, la jerarquía, un original en dos álbumes, etiquetas e historial, un grupo y un álbum inteligente. El verificador también aceptó una exportación con los registros v1 anteriores.
- Vitest comprobó el enlace a Papelera y el resultado de integridad. Pasaron Biome, la comprobación de tipos y la compilación. Vite mantiene el aviso registrado en F05-004.

## Seguimiento

Consulta la [guía de Almacenamiento](../user-guide/storage.md) y el [seguimiento de la fase](progress.md).
