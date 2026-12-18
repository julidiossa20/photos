# Fase 11 · Biblioteca familiar compartida

La fase 11.1 consolida el catálogo familiar y el acceso personal. Consulta el [modelo definitivo](phase-11-final-model.md) para el alcance aprobado, las reglas vigentes y la transición de datos.

## Validación focalizada

La [consolidación 00–11](consolidation-00-11.md) continúa esta evidencia con el rol restringido, Etiquetas, Similitudes y la restauración coordinada.

Se comprobó con PostgreSQL 18 de pruebas el acceso en ambos modos, la protección de la cuenta principal, los permisos heredados, la organización dentro de un árbol, la unión y deduplicación, la aprobación por lote, la ocultación personal, el rechazo, la retirada parcial y total y el bloqueo tras revocar acceso. Chromium mostró el Centro de control y la carpeta de un miembro en tamaño móvil. Las capturas son de datos sintéticos.

Se ejecutaron `npm run test:quick`, `npm run lint`, `npm run typecheck`, `npm run build` y la comprobación de formato de los archivos modificados. Los dos escenarios de integración se ejecutaron con el perfil `test` de Compose y bases sintéticas. Incluyen una carga sin permisos de carpeta, vídeo derivado por rangos, descarga original bloqueada en Mi perfil, degradaciones administrativas concurrentes y recuperación repetible de un original histórico. En Chromium se comprobaron también los apartados y la captura del artículo de Ayuda.

La base local de desarrollo consultada registraba la migración `FamilyAccess1760000022000`. La función `family_scope.folder_permission(uuid)`, esperada por el código de permisos individuales, devolvió SQLSTATE 42883 al consultarla allí. El inicio de sesión de prueba contra el contenedor previo devolvió 401, por lo que no se pudo atribuir a esa función cada error HTTP histórico. En la aplicación actual se comprobaron las rutas habituales de carpetas y álbumes en PostgreSQL aislado.

Para el selector de cuentas, la prueba HTTP usa PostgreSQL 18 con el rol `photos_app` y compara la misma cuenta en sesión propia y en representación. Cubre galería, búsqueda, favoritos, álbumes, carpetas, aportaciones y solicitudes. Comprueba el rechazo de un contexto anterior, revocación, suspensión, caducidad, atribución de escrituras y bloqueo de los controles de seguridad. En Chromium se compararon navegación y controles, se marcó un favorito visible en la sesión real y se abrió el artículo de Ayuda. El cambio desde el visor conserva un recuerdo autorizado y vuelve a **Fotografías** si se pierde el acceso, también en otra pestaña de la misma sesión. Las capturas usan datos sintéticos. [Selector](../evidence/phase-11/selector-cuenta-familiar.png) · [Visor](../evidence/phase-11/cuenta-familiar-en-visor.png) · [Perfil móvil](../evidence/phase-11/cuenta-familiar-perfil-movil.png)

La fase se integra en Photos v1.0.0. El [cierre técnico](release-1.0.0.md) registra las comprobaciones adicionales de instalación y representación para la última revisión.

## Historial sustituido

Las secciones siguientes documentan el modelo previo y conservan sus evidencias históricas. Para operar Photos, aplica el [modelo definitivo](phase-11-final-model.md).

### Alcance

En la planificación anterior, esta fase tenía como objetivo `v1.1.0`.

| Acción en la biblioteca familiar                  | Administrador | Colaborador | Lector |
| ------------------------------------------------- | ------------- | ----------- | ------ |
| Consultar y descargar contenido autorizado        | Sí            | Sí          | Sí     |
| Importar, editar y organizar contenido autorizado | Sí            | Sí          | —      |
| Gestionar accesos, Papelera y copias completas    | Sí            | —           | —      |

Cada biblioteca privada conserva su identificador y rutas de almacenamiento. La migración registra esos ámbitos, crea una familiar vacía y asigna su administración inicial a la cuenta administradora. Las demás cuentas entran al aceptar una invitación. El selector mantiene el ámbito activo por pestaña y lo muestra antes de importar.

La API familiar usa vistas PostgreSQL con contexto transaccional. Filtra los datos antes de servirlos o contarlos. Cada foto requiere cumplir su restricción propia y la de todos sus álbumes manuales restringidos. Solo la administración cambia esos permisos. La restricción de un álbum inteligente protege su colección y reglas. Sus coincidencias conservan la autorización de cada foto.

Compartir requiere selección y confirmación de la cuenta propietaria. Los bytes se enlazan dentro del mismo volumen y se deduplican por SHA-256 en la familiar. El catálogo registra quién importó o modificó. Revocar retira permisos, cancela trabajos pendientes y se comprueba en las nuevas solicitudes con la sesión existente. El respaldo coordinado conserva las membresías y los permisos.

### Fase 11.1 · Administración familiar y control de acceso

| Acción familiar                                                                     | Administrador | Colaborador | Lector |
| ----------------------------------------------------------------------------------- | ------------- | ----------- | ------ |
| Consultar vistas y derivados autorizados                                            | Sí            | Sí          | Sí     |
| Enviar aportaciones                                                                 | Sí            | Sí          | —      |
| Publicar, editar, organizar, descargar originales, exportar y gestionar la Papelera | Sí            | —           | —      |
| Gestionar cuentas, sesiones y permisos                                              | Sí            | —           | —      |

**Perfil → Cuentas familiares** centraliza solicitudes, estados, último acceso, roles e historial. El registro queda sujeto al entorno y a la configuración administrativa. Una cuenta nueva queda pendiente. La protección del último administrador se aplica a suspensión, degradación y revocación. Cambiar permisos o suspender revoca el acceso vigente y cancela los trabajos afectados.

El árbol permite asignar accesos a carpetas, subcarpetas y álbumes. Las denegaciones heredadas y las restricciones por foto o álbum manual se acumulan. Los álbumes inteligentes solo conceden acceso a la colección. La migración mantiene los permisos explícitos y limita los álbumes familiares anteriormente abiertos a miembros ya aceptados. Conserva cada biblioteca privada en su ámbito.

Las aportaciones se revisan antes de publicarse. Se conserva la autoría y SHA-256. El original privado se conserva al rechazar. Para lectores y colaboradores se bloquea el original y se sirven derivados autorizados con `private, no-store`.

### Validación focalizada

- Dos casos con PostgreSQL 18 verificaron la migración de un catálogo previo, separación de ámbitos, roles, permisos acumulativos, álbumes inteligentes restringidos, enlaces directos, conteos, autoría, importación familiar, exportación administrativa y revocación de trabajos.
- Chromium comprobó el selector, la confirmación de una foto privada compartida, su aparición en la galería familiar y el destino visible antes de importar.
- Pasaron formato, comprobación de tipos y compilación. Vite mantiene el aviso registrado en F05-004.

### Fase 11.1

- Dos casos con PostgreSQL 18 comprobaron la migración conservadora, registro y contraseña temporal, roles, aislamiento, herencia, restricciones acumulativas, moderación, revocación y reproducción MP4 derivada con peticiones parciales.
- La prueba de interfaz confirmó que el historial sigue disponible al colaborador con las opciones de descarga y organización ocultas. Compilación, tipos y formato verificados. Vite mantiene el aviso F05-004.

### Pulido web

El recorrido de [consolidación web](consolidation-00-11.md#pulido-web-posterior-a-be3cc55) reúne los cambios de experiencia, las evidencias de Chromium y la validación del pre-commit. La actividad reutiliza el historial de metadatos exportable para registrar acciones de organización y agrupación. La fase sigue a la espera de revisión y aprobación.

### Seguimiento

En el cierre web, Chromium comprobó el registro pendiente, el cambio de modo, la galería familiar y la revisión de aportaciones y solicitudes. El historial conserva el nombre del álbum manual retirado. Se reutilizan las evidencias del modelo de permisos y de la migración conservadora. [Consolidación final](consolidation-00-11.md#consolidación-final)

Consulta la [guía de Biblioteca familiar](../user-guide/family.md) y el [seguimiento de la fase](progress.md).
