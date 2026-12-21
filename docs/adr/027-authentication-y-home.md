# ADR 027 · Identidad central y datos domésticos

## Contexto

La instalación doméstica sirve Photos, Documents y Home bajo la misma cuenta. Cada aplicación necesita reglas de uso propias y las concesiones deben respetar a la cuenta representada.

## Decisión

Authentication publica su interfaz desde `/auth/` y las operaciones de cuenta desde `/api/v1/auth`. El workspace `apps/auth-api` aloja el motor de autenticación existente, las sesiones, los usuarios y la comprobación de la identidad efectiva. La API de composición mantiene los puntos históricos de registro, perfil y autenticación para conservar los clientes existentes. Home vive en `apps/home-web` y `apps/home-api`. Documents mantiene `apps/documents-web` y `packages/documents-api`. Los módulos HTTP se montan en un Express común. Nginx sirve cuatro compilaciones web independientes.

`packages/auth` contiene las concesiones de aplicación y el bloqueo de la biblioteca familiar. `packages/server-core` comparte configuración, errores y utilidades HTTP. `packages/storage` comparte originales, integridad, temporales y operaciones con el volumen. `packages/ui` conserva los componentes y los tokens compartidos. Las dependencias apuntan desde aplicaciones a paquetes comunes.

PostgreSQL conserva usuarios, sesiones, biblioteca familiar y catálogos históricos en sus tablas actuales. `application_access` guarda concesiones explícitas por persona y aplicación. Los miembros no administradores conservan Photos como acceso predeterminado. El Modo Administrador concede acceso a todas las aplicaciones durante la sesión. En Mi perfil, la cuenta administradora requiere concesiones explícitas para abrir aplicaciones. La representación usa las concesiones personales de la cuenta representada. La autorización se verifica con la identidad efectiva en el servidor y se vuelve a comprobar al iniciar una transacción de recursos. Cambiar una concesión incrementa la revisión de acceso de la cuenta y registra el cambio. Los permisos de carpeta son independientes de la concesión de aplicación.

Home utiliza un esquema propio, una fila de hogar por biblioteca familiar y unidades monetarias menores enteras. Registrar un pago actualiza la factura y registra un único movimiento asociado en la misma transacción. Las referencias a Documents y Photos se validan en su catálogo original. La lectura omite el identificador de una referencia que la cuenta efectiva no puede abrir.

El portal web reúne aplicaciones, cuenta, ayuda y administración global. Reutiliza el servicio de permisos familiares y el inventario de medios con los mismos controles del servidor. Vite y Nginx redirigen las rutas web históricas de perfil y administración. Photos mantiene los componentes históricos para Android y ofrece la revisión fotográfica en `/library/moderation`. Documents y Home conservan sus propios flujos.

El inventario agrupa los originales físicos por registro de `media_objects`, con un grupo para los compartidos entre Photos y Documents. La medición de vistas previas usa el volumen de originales. El contenido almacenado para las fotos de recetas se informa por separado. Las tareas de mantenimiento y recuperación conservan los procedimientos de consola.

## Consecuencias

La copia coordinada de PostgreSQL y el volumen conserva las cuentas, las asignaciones, los catálogos y los datos del hogar. Home referencia originales existentes y la actualización conserva las rutas públicas utilizadas por Photos. Las migraciones nuevas y la integración quedan para validación posterior. [Fase 13](../evolution/phase-13-home.md) · [Respaldo](../backup.md)
