# Fase 11.1 · Modelo definitivo de la biblioteca familiar

## Decisiones vigentes

Photos tiene un catálogo multimedia central. Las cuentas activas entran a Fotografías. Una cuenta tiene rol general Administrador o Miembro. El permiso de cada persona se concede en la carpeta principal y se hereda en todo su árbol.

| Nivel      | Alcance                                                                                                    |
| ---------- | ---------------------------------------------------------------------------------------------------------- |
| Sin acceso | La carpeta y sus referencias quedan fuera de las consultas.                                                |
| Consultar  | Permite consultar la carpeta, sus álbumes y sus fotos o vídeos publicados.                                 |
| Organizar  | Permite crear subcarpetas y álbumes internos y organizar referencias ya publicadas dentro del mismo árbol. |

Las referencias directas y las pertenencias a álbumes manuales actúan como unión. El catálogo conserva una sola fila visible por foto. Los álbumes inteligentes consultan contenido autorizado y, al abrirlos en Mi perfil, se limitan al árbol de su carpeta principal. Una foto sin referencia publicada queda disponible para la administración. Las carpetas y cuentas nuevas empiezan sin concesiones.

La sesión autenticada guarda el modo efectivo del administrador. Cada sesión nueva empieza en Mi perfil. La API vuelve a comprobar usuario activo, sesión, modo y revisión de autorización. Las vistas PostgreSQL limitan el catálogo, sus relaciones y los derivados. Los cambios administrativos y las escrituras del catálogo comparten un bloqueo transaccional. En navegador se remonta el contenido si cambia el modo o la revisión de acceso. La interfaz revalida el contexto al recuperar el foco y periódicamente.

## Comprobación de una cuenta familiar

El selector de acceso busca cuentas activas y aceptadas por nombre o correo. La sesión mantiene el administrador autenticado y registra una cuenta efectiva opcional. **Mi perfil** usa al titular con sus permisos personales. **Administrador** activa sus herramientas administrativas. **Como [nombre]** aplica a la cuenta seleccionada las mismas consultas, permisos y acciones ordinarias que al iniciar sesión directamente.

Cada solicitud queda vinculada al contexto en que comenzó. Al cambiar, el navegador descarta las peticiones y vistas anteriores, comprueba el acceso a la ruta abierta y usa **Fotografías** como destino alternativo. El servidor rechaza solicitudes de un contexto reemplazado y comprueba la elegibilidad y los permisos vigentes. Contraseñas y sesiones se gestionan desde el contexto propio. Las preferencias locales del navegador se mantienen. El historial registra quién administró y a qué cuenta se aplicó cada cambio. La migración `FamilySessionContext1760000030000` amplía la tabla de sesiones existente. [ADR 024](../adr/024-biblioteca-familiar-central.md) · [Guía de uso](../user-guide/family.md#comprobar-qué-puede-hacer-un-familiar)

## Aportaciones y conservación

Cada carga personal registra procedencia, cuenta, fecha, huella del original y estado de revisión. Dos aportaciones del mismo original conservan registros de procedencia independientes. La decisión registra administrador, destinos, fecha y estado de procesamiento observado. La aprobación publica referencias a carpetas principales y álbumes manuales. Las cargas administrativas se incorporan directamente. Cambiar a Mi perfil permite enviarlas a revisión.

Una solicitud de eliminación guarda la foto, el solicitante y las referencias autorizadas en ese momento. Oculta la foto solo para esa persona. La decisión registra quién actuó, las referencias retiradas y si se mantiene la ocultación. Enviar a Papelera exige confirmar todas las referencias vigentes. La purga del catálogo comprueba solicitudes y aportaciones pendientes y conserva los bytes conforme al procedimiento de almacenamiento.

## Qué sustituye este modelo

La selección de biblioteca privada o familiar, la aceptación de invitaciones, los roles Colaborador y Lector y el uso de restricciones acumulativas por carpeta, álbum y foto quedan como decisiones históricas de las fases 11 y 11.1. El acceso personal del administrador usa la misma autorización por carpeta que el de un miembro. El Centro de control sustituye la administración familiar integrada en Perfil.

## Transición de datos

La migración `1760000024000` conserva la biblioteca familiar existente y comienza con permisos explícitos vacíos. Si hay un único catálogo histórico con contenido y el familiar está vacío, reutiliza el identificador de ese catálogo, con sus rutas de volumen, referencias, metadatos e importaciones existentes. Conserva los vínculos de cuentas y el historial de administración. La migración no necesita un reinicio de datos.

Si existen varios catálogos históricos o el catálogo familiar ya está ocupado, las bibliotecas históricas se conservan fuera de la aplicación. La persona operadora puede usar `backup export UUID_CATÁLOGO_HISTÓRICO /respaldo/exportación` para verificar y conservar la estructura anterior. Con una sesión activa en modo Administrador y el mismo volumen, `node apps/api/dist/modules/media/cli.js recover-legacy UUID_ADMIN UUID_CATÁLOGO_HISTÓRICO` recupera los originales y metadatos de cada archivo como contenido por organizar. Se puede reintentar sin duplicar registros. Ejecuta `node apps/api/dist/modules/media/cli.js reconcile` para regenerar las copias JSON después de la recuperación. La estructura de álbumes, etiquetas e importaciones de esos catálogos históricos sigue disponible en el respaldo y se organiza explícitamente en el catálogo familiar. Conserva una copia coordinada de PostgreSQL y el volumen antes de una actualización. La exportación portable conserva estructuras y referencias de contenido. Para recuperar cuentas, permisos, aportaciones y solicitudes usa la copia coordinada. [Respaldo y restauración](../backup.md)

## Evidencias focalizadas

- [Ficha de la fase](phase-11-family-library.md#validación-focalizada).
- [Centro de control en Chromium](../evidence/phase-11/administracion.png).
- [Carpeta autorizada de un miembro en Chromium móvil](../evidence/phase-11/miembro.png).
- [Guía de la biblioteca familiar](../user-guide/family.md).
