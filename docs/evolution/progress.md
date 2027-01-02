# Seguimiento de Photos

## Fase actual

- 2027-01-02 · Recuerdos. Se confirmó el bloqueo de imágenes blob por CSP en la consola del navegador y se verificó la cabecera de /library por HTTPS. La regla se limita al frontend de Photos. Falta la comprobación visual con sesión iniciada.

**Android · Aplicación unificada.** En desarrollo, pendiente de la primera compilación real, de pruebas en dispositivo real, de la revisión independiente y de la aprobación del usuario. Una app Capacitor con Photos, Authentication, Documents y Home fusionados, plugins Java propios (sesión, dispositivo, archivos, transferencias, respaldo, notificaciones y actualización), cargas reanudables y distribución del APK desde el servidor. La segunda etapa da a cada despliegue su propia app con identidad permanente y la publica con el botón **Generar y publicar APK**: un equipo local emparejado compila la revisión desplegada en Docker y la firma con la clave de esa identidad, y el servidor verifica el APK antes de publicarlo. Añade además vídeo por enlaces firmados, recordatorios sincronizados y recibos vinculados. La CI solo compila el APK de depuración. [Ficha](phase-12-android.md) · [Guía técnica](../mobile.md) · [ADR 036](../adr/036-android-app-unificada.md) · [ADR 037](../adr/037-android-por-despliegue.md) · [Pendientes](pending-fixes.md#android)

**Photos · Despliegue portable.** Implementado y pendiente de revisión independiente. `docker-compose.prod.yml` funciona sin Private Server; la red `edge` se puede reconfigurar con variables opcionales que conservan los valores actuales; `x-private-server` declara de forma explícita las variables automáticas dentro del contrato vigente; las plantillas de entorno usan valores ficticios; la guía explica cómo instalar, inicializar, migrar y actualizar en cualquier servidor Linux. Sin migraciones ni cambios funcionales. No se ejecutó Docker: el YAML se validó con el analizador de Private Server, tanto con el contrato instalado como con el de la versión 2 en desarrollo, y la semántica de variables es idéntica a la anterior; se ejecutaron formato, lint, tipos, la prueba focalizada de configuración y la compilación. [Despliegue](../deployment.md) · [ADR 035](../adr/035-despliegue-portable.md)

**Photos · Asistente de presentaciones, reproducción y sistema de diseño.** Implementado y pendiente de revisión independiente. Nuevo asistente en tres pasos con criterios recurrentes y selección de todas las coincidencias en el servidor (sin migración: el criterio se guarda en la configuración JSONB existente), corrección de la reproducción que no avanzaba o se vaciaba, edición individual simplificada y tokens y primitivas comunes en `packages/ui`. Se ejecutaron formato, lint, tipos y pruebas focalizadas; no se ejecutaron la integración con PostgreSQL ni recorridos en navegador. [ADR 032](../adr/032-sistema-de-diseno-y-criterios-de-presentacion.md) · [Sistema de diseño](../design-system.md) · [Guía](../user-guide/organize.md#preparar-una-presentación) · [Pendientes](pending-fixes.md#mapas-mejoras-posibles-solo-plan)

Segunda pasada del sistema de diseño sobre todo `apps/web`: tokens de radio, color, sombra y capa en todos los módulos; `ConfirmDialog` sustituye a `window.confirm`; `EmptyState` en listas vacías; barra de acciones móvil por encima de la navegación inferior; segmentos de la cronología con 44 px en móvil. Sin cambios de lógica, permisos ni contratos.
**Photos · Estabilización.** Implementado y pendiente de revisión independiente. Corrige el guardado de presentaciones existentes (la lista añadía el estado calculado y el esquema estricto lo rechazaba) con errores por campo, separación entre fechas de búsqueda y de reproducción, sugerencia anual y bloqueo del doble envío; incorpora `OperationProgress`, `FieldError` y `FormErrorSummary` en `packages/ui`, el progreso real en cargas, importaciones, ZIP, lotes y mantenimiento, mensajes de formulario con campo y acción, y el original autorizado en el visor cuando faltan los derivados. Sin migraciones; contrato aditivo: `issues` en el 400 de `POST /media/presentations`. [Sistema de diseño](../design-system.md#progreso-de-operaciones) · [Guía](../user-guide/organize.md#preparar-una-presentación) · [Pendientes](pending-fixes.md#estabilización-de-photos)

**Photos · Ronda de simplicidad.** Implementado y pendiente de revisión. `parseInput` devuelve `issues` (ruta y mensaje en español) en todos los 400 `INVALID_INPUT`; Photos los marca en su campo. Las cargas esperan su turno ante `429 UPLOAD_BUSY` respetando `Retry-After` y muestran **En cola**. El perfil personal de administración recibe Photos por defecto como un miembro, sin migración ([ADR 034](../adr/034-photos-por-defecto-en-el-perfil-de-administracion.md)); el portal conserva **Activar modo Administrador** si el perfil no tiene aplicaciones.

**Documents · Anexos y navegación cronológica.** Implementado y pendiente de revisión independiente. Añade anexos con descarga ZIP, la lista por años y meses con cursor, el rediseño de la biblioteca y la consulta de anexos desde Home. Se ejecutaron formato, lint, tipos y las pruebas focalizadas de Documents y Home; no se ejecutaron la suite general, la integración con PostgreSQL ni recorridos en navegador. La subida corrige el rechazo de archivos sueltos, admite destino opcional hacia la bandeja de entrada y el diálogo de relaciones distingue anexos de documentos relacionados. [ADR 029](../adr/029-anexos-y-cronologia-documental.md) · [Guía](../user-guide/documents.md#encontrar-un-documento-por-su-fecha) · [ADR 030](../adr/030-subida-sin-destino-y-relaciones.md) · [Pendientes](pending-fixes.md#documents)

**Documents · Estabilización.** Implementado y pendiente de revisión independiente. Corrige el error interno de Favoritos, Vencimientos y las listas cronológicas, muestra errores con **Reintentar**, aísla la caché por cuenta y contexto, desvincula anexos de forma coherente (migración `DocumentAnnexUnlink1760000058000`), valida el vencimiento frente a la fecha del documento, divide importaciones de más de 5.000 archivos en lotes sin omitir ninguno y adapta la barra de la biblioteca al móvil. [Ficha](phase-12-documents.md#contratos) · [Pendientes](pending-fixes.md#documents)

**Documents · Importación desde el servidor.** Implementado y pendiente de revisión independiente. Private Server puede importar documentos desde un USB o disco del servidor con la bandeja y el actor de Photos, la ingesta oficial, progreso real, rechazados, cancelación y reanudación. [Contrato](phase-12-documents.md#contrato-para-private-server) · [ADR 033](../adr/033-importacion-documental-desde-el-servidor.md)

**Home · Estabilización.** Implementado y pendiente de revisión independiente. **Cerrar sesión** en la cabecera, historial de facturas por periodo sin importes a cero, estados de factura en el Calendario, resumen de campos rechazados y progreso al guardar la foto de una receta. **Facturas** muestra por defecto todas las del mes y una factura pagada admite recibo mediante `PUT /bills/{id}/document` (aditivo). Sin migraciones; el único cambio de contrato es aditivo. Se ejecutaron formato, lint, tipos y pruebas focalizadas de Home; no se ejecutaron la integración con PostgreSQL ni recorridos en navegador. [Guía](../user-guide/home.md#pagar-y-dar-seguimiento-a-facturas) · [Pendientes](pending-fixes.md#authentication-y-home)

**Home · Menús por periodos y simplificación de formularios.** Implementado y pendiente de revisión independiente. Formulario de comida sin nombre obligatorio y con siete momentos, vistas Día, Semana, Quincena y Mes, lista de compras por periodo con vista previa y copia de menús con confirmación explícita. Migración aditiva `HomeMealMoments1760000062000`. Revisión transversal de formularios en Photos, Documents, Authentication y Private Server. Se ejecutaron tipos, lint, pruebas unitarias focalizadas e integración de menús con PostgreSQL embebido; no se ejecutaron recorridos en navegador ni en Android. [Guía](../user-guide/home.md#planificar-comidas) · [Pendientes](pending-fixes.md#authentication-y-home)

En revisión: instalación consolidada y bloqueo de la cola de similitud. Consulta la [guía de PostgreSQL](../database.md) antes de utilizar una base existente.

Photos · Rediseño de biblioteca y presentaciones en revisión. Las [evidencias de navegador y pruebas](../evidence/redesign/README.md) detallan la cobertura y las verificaciones pendientes.

Photos · Segunda revisión del [índice global y la programación](../evidence/library-analysis/README.md) sobre la base 8083314. Cambios pendientes de aprobación del usuario.

**Photos · Presentaciones y revisión de fotografías.** En revisión independiente. El [informe de pruebas](../evidence/memories/README.md) enlaza las capturas de la biblioteca, la programación, el centro de organización y la comparación. La aprobación funcional y el despliegue corresponden al responsable del proyecto.

El [ensayo de publicación 2.0.0](release-2.0.0.md) registra el cierre funcional verificado, la restauración y el bloqueo de disponibilidad del servidor real.

**Authentication, Documents (12) y Home (13).** Estabilización del conjunto en `develop` para revisión independiente. Photos mantiene el alcance publicado de v1.0.0. [Fase 12](phase-12-documents.md) · [Fase 13](phase-13-home.md) · [Arquitectura de identidad](../adr/027-authentication-y-home.md)

El portal web **Mi espacio familiar** concentra las cuentas, los permisos, la actividad, el inventario y los procedimientos de respaldo. Photos conserva la revisión de aportaciones y solicitudes. Documents navega por la rama de carpetas en escritorio y Home reúne los saldos por moneda, el menú del día y la actividad del periodo. La suite del perfil `test` de Compose superó 173 pruebas en 28 archivos con PostgreSQL dedicado. Verificó la deduplicación del inventario y la foto de la receta planificada, además de las regresiones de permisos y recuperación. [Comparaciones visuales y matriz de rutas](../evidence/platform-redesign/README.md)

Home incorpora una preferencia de privacidad financiera por navegador, cuenta y contexto de representación. Inicio separa las tareas domésticas del resumen por país y moneda, y las ayudas de campos se abren dentro del formulario. [Evidencias de consolidación y prueba de privacidad](../evidence/platform-consolidation/README.md)

Mi perfil aplica las concesiones personales de la cuenta administradora tanto en el portal como en la API. Sus asignaciones se editan desde su ficha en Modo Administrador. [Guía del portal](../user-guide/authentication.md#asignar-aplicaciones)

La refactorización de las entradas web, los clientes Fetch y los routers de Home, Documents y familia queda registrada con su comparación de tamaño y el alcance de validación. [Refactorización del monorepo](monorepo-refactor.md)

Chromium recorrió las cuatro aplicaciones desde un origen común usando Docker y Vite. El cierre corrigió la redirección de Nginx en la ruta de datos de Home, el enlace de parámetros en PostgreSQL y la ayuda centralizada. Una recuperación integral aislada comprobó inicio de sesión, disponibilidad, SHA-256 y enlaces entre aplicaciones. El ensayo portable v2 recuperó datos de Home y texto indexado de Documents. Los resultados emplean cuentas, documentos y fotografías sintéticos. [Validaciones pendientes](pending-fixes.md#authentication-y-home)

La ampliación financiera de Home incorpora monedas simultáneas, cuentas, transferencias y deudas. Pasaron 172 pruebas con PostgreSQL, incluida la actualización desde el esquema anterior y la restauración portable. Chromium comprobó el recorrido de las cuatro aplicaciones, la sesión compartida, la creación de cuentas, una transferencia COP/EUR y la corrección y reversión de un pago en Vite, Docker, preproducción local y una instancia aislada con configuración de producción. Una copia coordinada verificó 82 archivos y recuperó en otra base las mismas cuentas, transferencias, deudas, pagos e historial. Los ensayos emplearon datos sintéticos. [Fase 13](phase-13-home.md)

La ampliación de facturas recurrentes permite programar servicios sin importe real, registrar la recepción antes de conocerlo y materializar vencimientos idempotentes independientes del pago. Las pruebas focalizadas de interfaz pasan; se añadió un caso de integración PostgreSQL para recepción, documento y pago que no se ejecutó en este entorno. La revisión del cambio queda pendiente. El propietario realizará las verificaciones en producción.

El filtro mensual de Home permite editar el año sin que los cambios parciales interrumpan la escritura. Chromium comprobó que la URL cambia al salir del campo y que un selector vacío recupera el periodo vigente. Las pruebas web y rápidas, los tipos, el formato y la compilación finalizaron correctamente.

La revisión de usabilidad reprodujo el rechazo de recetas en Nginx y verificó los límites por ruta. Chromium recorrió las cuatro aplicaciones en Vite aislado, Docker y una instancia aislada con configuración de producción, en seis anchos y ambos temas. Probó dos fotografías públicas de distinta resolución, los errores de ingredientes y la selección de una foto de la tercera página. Una pasada adicional por 32 rutas detectó el desbordamiento de la tabla financiera a 320 px y se verificó la corrección en ambos temas. PostgreSQL comprobó la generación de compras con medidas compatibles y mantuvo separadas las incompatibles.

Chromium comprobó el ejemplo guiado de ingredientes y la apertura y el cierre con teclado de las cuatro ayudas de campo. También guardó una receta con una foto propia de Home. La integración con PostgreSQL verificó los permisos, la conservación de la foto al editar y su recuperación desde una copia portable.

La suite de Compose superó 171 pruebas en 27 archivos con PostgreSQL dedicado e integraciones habilitadas. El formato, el lint, la comprobación de tipos y la compilación finalizaron correctamente. La restauración portable v1 también pasó en otra base y volumen.

## Cierre web v1.0.0

| Punto             | Estado                                                                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Fase              | 11.1 · Consolidación definitiva de la biblioteca familiar                                                                   |
| Objetivo del plan | `v1.0.0` · Primera versión estable de las fases 00–11                                                                       |
| Desarrollo        | Catálogo central, permisos de carpeta principal, modos de sesión y moderación. [Modelo definitivo](phase-11-final-model.md) |
| Pruebas           | [Validación focalizada de la fase](phase-11-family-library.md#validación-focalizada)                                        |
| Publicación       | v1.0.0 publicada por el propietario. [Correcciones diferidas](pending-fixes.md)                                             |

La [consolidación 00–11](consolidation-00-11.md) registra las correcciones transversales, las mediciones y la restauración coordinada. El [cierre técnico de v1.0.0](release-1.0.0.md) queda para la última revisión independiente y la autorización de publicación.

El [selector de cuentas familiares](phase-11-final-model.md#comprobación-de-una-cuenta-familiar) permite verificar las asignaciones desde la sesión administrativa. La ampliación forma parte de la revisión de la fase 11.1.

El pulido web sobre `be3cc55` se registra en [Consolidación 00–11](consolidation-00-11.md#pulido-web-posterior-a-be3cc55). La fase 11 sigue abierta para revisión y aprobación.

La ampliación de [Lugares](phase-08-places.md#ampliación-en-la-consolidación-0011) forma parte de la consolidación final 00–11. Android e inteligencia multimedia local quedan para etapas posteriores.

[Puesta en funcionamiento de Lugares](phase-08-places.md#puesta-en-funcionamiento). Reparación del esquema, activación sencilla del mapa detallado y reconocimiento aproximado local.

[Auditoría de coordenadas GPS](phase-08-places.md#integridad-de-coordenadas-gps). Correcciones verificadas con datos sintéticos. Falta revisar las fotografías señaladas en el catálogo del propietario.

El desarrollo funcional web de las fases 00–11 queda presentado para revisión independiente y aprobación. La validación en producción y la evaluación de Android mantienen sus propios pendientes. [Resultado de la consolidación](consolidation-00-11.md#consolidación-final) · [Registro de validaciones pendientes](pending-fixes.md#pendientes-para-después-de-la-consolidación-web)

La [auditoría web posterior](web-audit-00-11.md) añade pruebas de navegador y API aislados, una restauración coordinada con el modelo familiar vigente, mediciones de catálogo a 100.000 registros y las correcciones de acceso, actividad familiar y Nginx. Queda presentada para revisión independiente.

## Fases anteriores

La base funcional y el diseño se aprobaron en **v0.1.0**. Las fases **00** (consolidación técnica), **01** (navegación cronológica) y **02** (carpetas virtuales y álbumes) están completas. [Publicación de referencia v0.3.0](https://github.com/julidiossa20/photos/releases/tag/v0.3.0)

La **fase 03** (etiquetas y metadatos, objetivo `v0.4.0`) está **aprobada técnicamente**. El cierre registró 109 pruebas en Docker con PostgreSQL 18, además de formato, lint, tipos y compilación. [Evidencias de la fase 03](phase-03-tags-metadata.md#cierre-técnico)

La **fase 04** (Centro de organización) está **aprobada técnicamente** y la versión local del proyecto es `0.5.0`. La revisión del progreso y la selección masiva comprobó la concurrencia con dos sesiones HTTP y la barra en Chromium. [Evidencias de la fase 04](phase-04-organization.md#cierre-técnico)

La **fase 05** (Importaciones inteligentes y centro de ayuda, objetivo `v0.6.0`) está **aprobada para continuar**. Las validaciones y mejoras diferidas constan en el [registro único](pending-fixes.md). [Evidencias de la fase 05](phase-05-smart-imports.md#matriz-de-cierre)

La **fase 06** (Duplicados y agrupaciones, objetivo `v0.7.0`) está **aprobada para continuar**. [Validación focalizada](phase-06-duplicates.md#validación-focalizada)

La **fase 07** (Búsqueda y exploración, objetivo `v0.8.0`) está **aprobada para continuar**. [Validación focalizada](phase-07-search-explore.md#validación-focalizada)

La **fase 08** (Lugares y mapas, objetivo `v0.9.0`) está **aprobada para continuar**. [Validación focalizada](phase-08-places.md#validación-focalizada)

La **fase 09** (Almacenamiento y conservación, objetivo `v0.10.0`) está **aprobada para continuar**. [Validación focalizada](phase-09-storage.md#validación-focalizada)

La **fase 10** está **aprobada en su validación web mínima**. La auditoría web y el cierre técnico aportan la evidencia adicional para la revisión de estabilidad. [Comprobación de integración](phase-10-web-validation.md) · [Auditoría web](web-audit-00-11.md)

El [plan maestro](master-plan.md#5-plan-maestro-aprobado) conserva el orden y las versiones objetivo. El [índice de fichas](README.md#índice) enlaza el alcance y las evidencias de cada fase.

## Configuración de producción

La plantilla manual queda en ocho valores, incluidos los dos datos opcionales de administración inicial. Se verificó el Compose local de producción con seis servicios, generación de credenciales y cuentas SQL separadas. En desarrollo se comprobó el acceso a las cuatro entradas y la actualización CSS en caliente de /auth/. En el Samsung se actualizó la instancia de prueba desde el formulario de Private Server, de b280731536 a c14d655340 en develop. Se conservaron la configuración y las identidades de la base y los directorios. Los cinco servicios quedaron operativos y la cuenta previa inició sesión por HTTPS.

## Registro de cuentas

Se eliminó la doble condición de entorno y base de datos. El control **Aceptar solicitudes nuevas** afecta a las solicitudes de familiares. Se verificaron cinco casos en dos archivos de pruebas con PostgreSQL 18 de laboratorio, incluidos el alta y el restablecimiento del administrador y el cierre en los dos canales. Los cuatro proyectos TypeScript afectados pasaron la comprobación. En ps-cierre la versión publicada c14d655 requiere mantener habilitada su opción de compatibilidad hasta actualizar.

### 29 de diciembre de 2026 · Cargas

- Centro de control: límites por archivo multimedia, documento y carpeta. Importación por lotes con análisis único y barra de actividad. Aportaciones familiares de carpetas descomprimidas bajo revisión. Retirado el selector ZIP.
- Validación local: tipos de web y API, dos pruebas de interfaz y tres pruebas con PostgreSQL aislado. Se comprobó la unión de lotes, la autorización, el límite de archivo y la importación con JSON y la extracción de metadatos con ExifTool del contenedor. Falta probar en el Samsung la exportación de 5.185,9 MiB.
