# Fase 10 · Validación web mínima

## Alcance

El cierre mínimo comprueba un recorrido integrado en la web. Las comprobaciones posteriores de la versión estable se documentan en la [auditoría web](web-audit-00-11.md) y en el [cierre técnico de v1.0.0](release-1.0.0.md).

Se reutilizan los resultados vigentes de formato, tipos, compilación y restauración de la [fase 09](phase-09-storage.md#validación-focalizada).

## Comprobación de integración

Pasó un recorrido en Chromium sobre la compilación existente, con la API real, PostgreSQL 18 y un volumen sintético efímero. Se comprobó la redirección al iniciar sin sesión, el acceso con una cuenta de prueba, la miniatura en la galería y la vista previa en el visor.

El recorrido utilizó un puente temporal de loopback para acceder a la API del contenedor. La validación del proxy de referencia queda en F10-002. No se detectaron bloqueos en el recorrido comprobado.

## Validación integral de la ayuda

La revisión del centro de ayuda y su correspondencia con la guía y la interfaz se incluyen en F10-005. [Registro de validaciones diferidas](pending-fixes.md).

## Seguimiento

La [tabla de progreso](progress.md) registra la comprobación mínima y el estado de aprobación.
