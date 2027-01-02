# Registro de cambios

## Unreleased

- Photos permite las imágenes temporales del carrusel de recuerdos mediante `img-src 'self' blob:`. Al actualizar la imagen web, recarga la biblioteca para recibir la nueva política.

- Home simplifica **Menús**: el formulario se titula **Planificar comida** o **Editar comida**, trae la fecha del día desde el que se abre, ofrece siete momentos (Desayuno, Media mañana, Almuerzo, Merienda / Algo, Cena, Tentempié nocturno y Otro, con nombre opcional) y toma el nombre de la receta; sin receta pregunta, opcionalmente, **¿Qué vamos a comer?**. Las comidas anteriores conservan su nombre. La planificación tiene vistas **Día**, **Semana**, **Quincena** (1–15 y 16–fin de mes) y **Mes** con una sola barra de navegación, y recuerda la última vista. **Lista de compras** calcula los ingredientes de cualquier periodo o intervalo con vista previa editable, permite excluir lo que ya hay en casa y elegir o crear la lista; regenerar el mismo periodo actualiza sin duplicar y no toca productos manuales ni comprados. **Copiar menú** muestra origen y destino, avisa de las comidas existentes y solo sustituye con confirmación explícita. Migración `HomeMealMoments1760000062000` (aditiva: `slot_label` y nuevos momentos) y nuevos `POST /meals/shopping` y vista previa en `POST /meals/copy`. [Guía](docs/user-guide/home.md#planificar-comidas)
- Photos para Android, segunda etapa: cada despliegue tiene su propia app con una identidad permanente (identificador, nombre, dominio y CA pública) guardada en PostgreSQL, de modo que las apps de varios servidores conviven en el mismo teléfono; las instalaciones que ya publicaron `dev.julidiossa.photos` lo conservan. La administración publica con un solo botón, **Generar y publicar APK** en **Configuración → Aplicación → Aplicación Android** (con el modo administrador activo): un equipo de compilación emparejado (`npm run android:builder`) recoge el trabajo, compila en Docker la misma revisión que la web desplegada, firma con la clave de esa identidad (`npm run android:signing`, con copia de recuperación cifrada) y sube el APK, que el servidor verifica (firma, firmante, identificador, versión y compilación _release_) antes de publicarlo; si algo falla, la versión publicada no cambia. Los APK se guardan en el volumen `android-releases` (versión actual y anterior), que requiere la versión 2 del contrato de Private Server. También: QR para descargar el APK desde el ordenador, exportación e importación de la identidad para cambiar de servidor, vídeos que se reproducen al momento mediante enlaces firmados de corta duración, recordatorios sincronizados con el servidor sin duplicados y recibos que se vinculan solos a su factura o movimiento. La CI solo compila el APK de depuración. [Android](docs/mobile.md) · [Guía de usuario](docs/user-guide/android.md) · [ADR 037](docs/adr/037-android-por-despliegue.md)
- Photos para Android: una sola app (`dev.julidiossa.photos`) reúne Photos, Documents, Home y la cuenta con navegación inferior, conexión con el servidor configurable al abrirla por primera vez, CA privada incluida en la compilación, bloqueo con huella o bloqueo de pantalla, respaldo automático de fotos y vídeos en segundo plano (carpetas, Wi-Fi, carga y archivos anteriores), cargas reanudables por fragmentos que continúan tras cerrar la app (`/api/v1/uploads/sessions`), compartir desde otras apps, fotografiar páginas y unirlas en un PDF para Documents, descargas en `Download/Photos`, notificaciones locales por categoría y **Configuración** reorganizada en Cuenta, Almacenamiento y sincronización, Preferencias y Aplicación. Photos distribuye el APK firmado: la administración lo publica en **Almacenamiento → Aplicación Android** o con el comando `publish` de `apps/api/dist/modules/android/cli.js`, la web ofrece **Descargar aplicación Android** (también sin sesión con `ANDROID_PUBLIC_DOWNLOAD=true`) y la app avisa de las actualizaciones y comprueba firma y SHA-256 antes de instalar. El APK se compila y firma solo en GitHub Actions (`.github/workflows/android.yml`). Tras instalar esta versión hay que iniciar sesión una vez más. [Android](docs/mobile.md) · [Guía de usuario](docs/user-guide/android.md) · [ADR 036](docs/adr/036-android-app-unificada.md)
- Photos es portable: `docker-compose.prod.yml` funciona con Docker Compose estándar en Private Server, en otro servidor Linux o en un mini-PC. La red interna `edge` admite `PHOTOS_EDGE_SUBNET`, `PHOTOS_TLS_PROXY_IP` y `PHOTOS_WEB_IP` con los mismos valores predeterminados, `x-private-server` declara explícitamente las variables automáticas sin claves nuevas, las plantillas de entorno usan valores ficticios y marcan las variables obligatorias y sensibles, y la guía de despliegue documenta la inicialización y las migraciones fuera de Private Server sin datos de una instalación concreta. Las instalaciones existentes se actualizan sin reinstalar ni regenerar secretos. [Despliegue](docs/deployment.md) · [ADR 035](docs/adr/035-despliegue-portable.md)
- Se retira la página de bienvenida de Photos. Sin sesión, Photos, Documents y Home abren directamente **Iniciar sesión** y, tras entrar, la página pedida si la cuenta tiene acceso; el destino de retorno se valida contra las rutas de la plataforma.
- El inicio de sesión central muestra la identidad de cada aplicación con imagen en escritorio, formulario primero en móvil, campos de 44 px y botón accesible para mostrar la contraseña.
- Photos rediseña **Nueva presentación** como un asistente en tres pasos (Elegir fotos, Revisar selección y Programar). Busca por fechas exactas, por las mismas fechas cada año (también si cruzan el fin de año), por mes o día de todos los años, carpeta, álbum, etiquetas, favoritas o nombre, y **Seleccionar todas las coincidencias** resuelve el criterio en el servidor. La programación admite siempre, entre dos fechas o cada año, con prioridad y resumen.
- Corrige la presentación que no avanzaba con tiempos de 15 segundos o más y las celebraciones que se quedaban en blanco cada minuto. La reproducción salta las fotos que no se pueden cargar, cancela las descargas que ya no se necesitan y libera la memoria de las imágenes descartadas.
- **Editar información** de un archivo muestra los valores actuales, incluida la marca de favorita, en una columna en el móvil y dos en escritorio, y guarda solo lo que cambia.
- Sistema de diseño común: nueva paleta clara y oscura con fondos neutros y verde solo para identidad, acción principal, navegación activa y selección; tokens de tipografía, espaciado, radios, sombras, movimiento y capas; y primitivas compartidas (indicador de pasos, tarjetas de opción, rejilla seleccionable, campos, barra de acciones, resumen lateral, interruptor, migas, ayuda emergente y selector de archivos). [Sistema de diseño](docs/design-system.md)
- Fotografías aplica el sistema de diseño en todas sus vistas: radios, colores, sombras y capas salen del tema; las confirmaciones de transferencias, sugerencias y permisos sin guardar usan un diálogo propio en lugar del aviso del navegador; las listas vacías muestran un estado vacío común; la barra de acciones móvil queda por encima de la navegación inferior y los controles del mapa siguen el tema.
- Corrige «Revisa los datos de la presentación antes de guardar» al editar, activar o desactivar una presentación ya guardada: la lista incluía el estado calculado y el esquema lo rechazaba. El asistente señala ahora cada campo rechazado debajo del control, resume «Corrige el campo X antes de guardar», vuelve al paso del primer error, conserva la selección, distingue validación, permisos, conexión y errores internos, y evita envíos dobles. Separa **Fechas para buscar fotos** de **Fechas de reproducción** y sugiere (sin activarla) la reproducción anual cuando la búsqueda es anual. `POST /api/v1/media/presentations` devuelve los campos rechazados en `issues`.
- Progreso común de transferencias y operaciones en Photos: cargas con bytes reales, velocidad y tiempo restante, importaciones, descargas ZIP (o «Descarga iniciada» cuando la gestiona el navegador), operaciones por lotes y mantenimiento de vistas previas, con aviso de desconexión cuando el estado deja de actualizarse.
- Los formularios de Photos sustituyen los mensajes genéricos por el campo afectado y la acción para corregirlo, y llevan el foco al primer campo con error.
- El visor muestra a la administración el original cuando faltan la vista previa y la miniatura, y **Mantenimiento multimedia** indica el progreso de la revisión y de la cola de regeneración. La cinta de miniaturas de la presentación no superpone textos de carga.
- Todas las API que validan con `parseInput` devuelven en el error 400 `INVALID_INPUT` la lista `issues` con la ruta de cada campo rechazado y un mensaje en español; Photos lo marca debajo del campo (por ejemplo al crear o editar carpetas y álbumes) y resume cuántos campos hay que corregir.
- Los formularios de Photos, Documents y Home que guardan datos (familia y permisos, aportaciones, retiradas, compartir, álbumes inteligentes, etiquetas, ubicación, mapa, presentaciones, grupos de fotos, relaciones y anexos de documentos, movimientos, transferencias, pagos, recibos y programación de facturas) marcan debajo de cada campo el motivo del rechazo del servidor, resumen «Corrige N campos antes de guardar» con enlaces cuando hay varios, enfocan el primero y conservan lo escrito. Los avisos sin campo dicen qué dato corregir en lugar de «Revisa los datos enviados».
- Las cargas de Photos y Documents esperan su turno cuando ya hay dos en curso: el cliente respeta `Retry-After`, muestra **En cola** y reintenta solo, sin que tengas que volver a pulsar. El límite del servidor no cambia.
- El perfil personal de administración tiene Photos por defecto, igual que cualquier miembro, y tras la configuración inicial abre Photos sin activar el modo Administrador; Documents y Home siguen necesitando asignación. Si el perfil no tiene ninguna aplicación, el portal ofrece **Activar modo Administrador**. [ADR 034](docs/adr/034-photos-por-defecto-en-el-perfil-de-administracion.md)
- Documents permite adjuntar anexos a un documento (justificantes, traducciones, apostillas, pruebas…), ordenarlos, desvincularlos sin perder el archivo y descargarlos junto al principal en un ZIP. Home muestra los anexos autorizados de la factura vinculada sin marcarla como pagada.
- La biblioteca de Documents se recorre por años, meses y documentos con carga continua, índice temporal, **Ir a fecha** en móvil y retorno a la misma posición al cerrar el visor. Incorpora filtros con etiquetas, vista de lista ordenable, densidad, accesos rápidos a carpetas, búsqueda por alcance y etiquetado por lotes que conserva las etiquetas existentes.
- Corrige la subida de archivos sueltos en Documents, que se rechazaba por la fecha con barras de la etiqueta de importación. La subida ofrece **Seleccionar archivos**, **Seleccionar carpeta** y arrastrar y soltar (también carpetas), destino opcional con la bandeja de entrada por defecto, progreso por archivo y total, errores por archivo sin detener el lote y **Reintentar fallidos**.
- El diálogo **Relacionar documento** elige el documento en tarjetas y la ayuda distingue un anexo (forma parte del documento) de un documento relacionado (independiente y visible desde ambos).
- Documents adopta el sistema de diseño común: el inicio muestra las carpetas principales y los recientes agrupados por mes en filas compactas con menú **⋮**, las acciones de carpeta se agrupan en un menú, el visor reúne la navegación entre documentos y la descarga en una barra compacta, los diálogos de edición y confirmación incluyen **Cancelar** y los estilos usan solo variables del tema.
- Corrige el «Ocurrió un error interno.» de Favoritos, Vencimientos y la biblioteca de Documents agrupada por fechas. Los errores de carga muestran el motivo y **Reintentar** en lugar de listas vacías, también en anexos y documentos relacionados, y la biblioteca no reutiliza datos de otra cuenta o contexto familiar.
- Documents divide las importaciones de más de 5.000 archivos en lotes sin omitir ninguno, informa de los archivos que el navegador no pudo leer y muestra el progreso con el componente común. La fecha de vencimiento no puede ser anterior a la fecha del documento, la confirmación explica qué ocurre con los anexos y eliminar un principal desvincula sus anexos sin errores.
- Documents explica qué formato no se admite y cuáles puedes subir, pone **En cola** y reenvía solo los archivos cuando el servidor está ocupado, y sustituye el selector de densidad por el menú **Tamaño de las tarjetas**; la lista vacía ya no muestra «0 documentos en esta página».
- Documents importa desde un USB o disco conectado al servidor para Private Server: misma cuenta autorizada y bandeja en solo lectura que Photos, ingesta oficial con bandeja de entrada por defecto, subcarpetas, omisión de duplicados por contenido, registro de rechazados, progreso real, cancelación y reanudación sin repetir archivos.
- Home aplica la nueva paleta: fondos neutros y verde solo para la marca, la acción principal, la navegación activa y la selección. Inicio destaca el menú de hoy con foto, marca compras desde una lista con casillas circulares, muestra el próximo pago y el saldo disponible con cifras grandes.
- Las tarjetas de Home dejan una acción principal a la vista y agrupan el resto en el menú **⋯**. Las recetas muestran foto o un marcador neutro, raciones y tiempo; los ingredientes se ordenan con botones de icono.
- El Calendario de Home usa el mismo selector **Día**, **Semana** y **Mes** que Menús, una cuadrícula mensual por días de la semana en escritorio y una lista en móvil.
- Home añade **Cerrar sesión** en **Opciones de cuenta**. **Facturas por periodo** muestra mes, importe y estado, con **Prevista** o **Sin importe** en lugar de 0; el Calendario indica el estado de cada factura.
- Los formularios de Home resumen los campos rechazados con enlaces a cada uno y conservan lo escrito; guardar una receta con foto muestra el progreso de la operación.
- **Facturas** muestra por defecto todas las del mes con su estado (las pagadas ya no desaparecen) y el filtro **Estado** es opcional. Los importes de los formularios indican su moneda. Una factura pagada admite **Adjuntar recibo** sin cambiar importe, fechas ni pago.

- Photos instala el esquema en una sola migración y verifica los permisos de la cola de similitud. El historial anterior requiere revisar el origen de la base antes de aplicar cambios.

- Photos incorpora una cinta opcional de miniaturas por perfil, controles de pantalla completa que se ocultan tras unos segundos de inactividad y reproducción automática configurable. En móvil, abre el avatar para cambiar de aplicación o de modo de administración.

- Photos analiza las incorporaciones y el catálogo anterior en segundo plano, compara grupos completos y registra la revisión por categoría. Los duplicados con varios orígenes conservan su original. Presentaciones distingue el mes en curso de los aniversarios, incorpora pestañas de selección y mantiene visible la foto actual hasta decodificar la siguiente.

- Photos muestra recuerdos en Fotografías. La administración puede elegir criterios para cada persona y aprobar fotos para celebraciones con horario y zona horaria. Organizar permite revisar orígenes y comparar sugerencias antes de decidir qué conservar.

- Las carpetas se analizan por lotes con progreso. La administración puede limitar las cargas. Los familiares pueden aportar carpetas descomprimidas. Se retira el selector ZIP.

- Reorganiza los clientes HTTP, las rutas de Home, Documents y familia, y las pantallas de las cuatro aplicaciones por responsabilidad, conservando las entradas públicas.
- Mi perfil aplica las asignaciones personales también a las cuentas administradoras. El acceso a todas las aplicaciones se habilita con Modo Administrador.
- Home permite ocultar importes, tasas y gráficos de todo el hogar con una preferencia independiente por cuenta y representación. La exportación CSV avisa cuando contiene cifras ocultas en pantalla.
- Inicio de Home separa tareas domésticas de finanzas, usa miniaturas para el menú y agrupa saldos por el país y la moneda que figuran en los registros. Las ayudas de campo de la plataforma pueden quedar abiertas junto al control.

- El portal **Mi espacio familiar** reúne aplicaciones, cuenta y ayuda. El Centro de control centraliza accesos, permisos de carpetas, representación, actividad, inventario y guías de respaldo.
- Photos agrupa los filtros avanzados, Documents incorpora navegación lateral por carpetas y Home organiza Hogar, Finanzas y Organización con el menú de hoy ilustrado cuando hay fotos. Comparten la paleta, los componentes de navegación y el aviso de representación.

- Home acepta fotos de recetas a través de Nginx, pagina las imágenes vinculables y mejora el formulario con fracciones, unidades y vista previa. La lista de compras reúne unidades compatibles.
- Home tiene navegación inferior en móvil. Authentication agrupa las opciones de cuenta y el selector de aplicaciones se mantiene dentro de la pantalla.

- Home simplifica el formulario de recetas y guarda fotos propias de los platos. Photos, Documents y Home muestran ayuda breve en campos que requieren contexto.

- Inicio de Home muestra el saldo acumulado al cierre del periodo por moneda, junto al resultado del mes. El saldo anterior se mantiene al cambiar de mes o año.

- Home permite terminar de editar el año del periodo mensual antes de actualizar los datos.

- Home registra finanzas simultáneas en COP y EUR, con filtros por país y totales separados por moneda. Añade cuentas manuales, transferencias con tasa y comisión, y deudas con pagos corregibles e historial. La migración conserva los importes y la copia portable incorpora los datos nuevos.
- Home programa servicios recurrentes sin exigir un importe real, conserva facturas independientes por periodo y permite registrar su recepción antes de conocer el importe. Los pagos crean o vinculan un único gasto. El historial separa países y monedas, muestra totales del periodo seleccionado y evolución de importes pagados.

- La ayuda global incorpora ejemplos guiados de cuentas, documentos y Home, con enlaces desde el visor y las secciones del hogar.

- El centro de ayuda web se abre desde el portal de Authentication y reúne Photos, Documents, Home y Mi cuenta.
- Home carga sus secciones con los parámetros que requiere cada consulta. Las aplicaciones muestran en español los errores de conexión.
- La recuperación portable conserva los tipos de grupos, los movimientos y retiros de Home, y los pagos revertidos. El desempaquetado integral prepara los directorios que requiere la API.

- Authentication concentra el acceso web, la selección de aplicaciones y la gestión de cuentas, contraseñas y sesiones. Documents y Home requieren una concesión por cuenta familiar.
- Home incorpora menús, recetas, compras, movimientos, facturas, presupuestos, metas, calendario e informes domésticos. Puede vincular documentos e imágenes autorizados.
- Nginx sirve cuatro frontends desde el mismo origen y monta los backends en el proceso Express existente.

- Documents incorpora un catálogo y un árbol independientes con sesión, permisos, componentes y almacenamiento físico compartidos con Photos.
- La biblioteca documental incorpora cargas por lotes, carpetas, etiquetas, favoritos, moderación, Archivo y Papelera, con descarga de originales según la carpeta autorizada.
- El procesamiento local prepara páginas PDF y Office, extrae texto y aplica OCR en español e inglés. La recuperación coordinada incluye el catálogo documental.

## 1.0.0

- Primera versión web estable de Photos. Reúne las fases 00–11.
- La instalación crea el rol restringido antes de migrar y aplica las mismas concesiones explícitas en instalaciones nuevas y existentes. Disponibilidad comprueba el esquema familiar y el acceso de la API.
- El historial administrativo describe en español las aportaciones, los favoritos y la organización realizada en representación.
- CI verifica los cambios en `develop` y `main`, además de las solicitudes de cambio.

- El cambio obligatorio de contraseña temporal usa el mismo diseño que el acceso. La actividad familiar distingue sus pestañas y admite navegación por teclado. El selector muestra el nombre completo de la cuenta representada, también en móvil.
- Álbumes y Perfil se cargan al entrar en sus vistas. El ensayo sintético de recuperación verifica el catálogo familiar vigente y el permiso heredado del álbum restaurado.
- Nginx aplica el mismo límite de 32 KiB que la API a la edición masiva de metadatos.
- Salir de Lugares conserva el destino elegido aunque el mapa emita un último cambio de encuadre.
- Galería, búsqueda y cronología reutilizan las filas autorizadas al consultar el estado de procesamiento y reducen el coste de lectura de la biblioteca familiar.

- El selector de acceso permite usar Photos como una cuenta familiar activa, con sus permisos y favoritos. Las escrituras conservan la atribución de la persona administradora y la cuenta seleccionada.

- Lugares recupera las miniaturas con contador en agrupaciones y abre el visor desde los marcadores individuales. El mapa detallado prioriza etiquetas en español y mejora el contraste en tema oscuro sin perder el encuadre al cambiar de apariencia.
- El registro confirma cuándo una solicitud queda pendiente de aprobación. La retirada de un álbum manual conserva en el historial el nombre del destino retirado.

- Lugares conserva el GPS exacto al importar y mostrar marcadores individuales. La revisión administrativa identifica fuentes contradictorias y permite simular reparaciones por lotes sobre originales verificados.

- Reparada la configuración de mapas en bases que ya habían aplicado la primera migración. El mapa básico muestra nombres, el detallado puede reintentarse y Photos reconoce países y ciudades cercanas sin configurar un servicio externo.

- Lugares incorpora MapLibre, agrupaciones por región, filtros, una galería sincronizada y edición geográfica desde el visor. La cartografía detallada y la resolución de ubicaciones tienen permisos independientes.
- La espera progresiva de inicio de sesión persiste en PostgreSQL. El pre-commit bloquea diagnósticos de lint informativos y las pruebas web detectan avisos inesperados de React.

- La importación web ofrece tarjetas de origen, un paso de revisión y acceso a los informes históricos. El visor conserva el panel abierto al recorrer recuerdos y separa los datos de organización, acceso, origen y actividad.
- El Centro de control enlaza directamente las tareas y muestra tarjetas de moderación con vistas previas privadas. Los permisos usan controles de tres opciones y una muestra paginada.
- Las contraseñas familiares admiten cuatro caracteres. La promoción a Administrador exige una nueva contraseña de doce caracteres. El hook valida formato, lint, tipos y pruebas rápidas sobre una copia del índice.

- Corregidos Etiquetas y Similitudes al consultar las vistas familiares. Los conteos de etiquetas se calculan sobre la página solicitada y las referencias autorizadas se resuelven como conjunto.
- El listado anterior de cuentas exige modo Administrador. La activación inicial habilita una cuenta pendiente con el mismo correo y la restauración conserva la atribución de los cambios de metadatos.
- Visor, Etiquetas e Importaciones se cargan al entrar en sus rutas.

- Consolidada la biblioteca familiar en un catálogo con acceso heredado por carpeta principal y unión de referencias. Cada sesión administrativa empieza en Mi perfil.
- El Centro de control reúne cuentas, permisos, aportaciones, solicitudes de eliminación, contenido sin organizar, almacenamiento e historial.
- Las aportaciones conservan procedencias independientes para archivos idénticos y admiten aprobación por lotes. Las solicitudes de eliminación ocultan el recuerdo para quien las envía y permiten retirar referencias concretas.
- La migración conserva originales e incorpora un catálogo histórico único cuando el familiar está vacío. Los nuevos permisos se conceden explícitamente.

- Almacenamiento muestra el espacio de originales y derivados, los archivos más grandes y el acceso a Papelera. Permite comprobar el SHA-256 de originales propios.
- La exportación portable v1 conserva jerarquías, etiquetas, historial, grupos y álbumes inteligentes. La CLI verifica y restaura la biblioteca en un volumen distinto, conservando los originales.

- Lugares muestra un mapa privado con búsqueda local de ciudades y países, grupos de fotografías y enlaces a la galería. Desde el visor se puede abrir el mapa y corregir las coordenadas del catálogo conservando el original.

- Buscar combina texto, etiquetas, álbumes, fechas, procedencia, datos técnicos y estado de organización. Las búsquedas se pueden guardar como álbumes inteligentes que se actualizan con la biblioteca.

- El visor permite comparar fotos similares lado a lado con su resolución, tamaño y metadatos. Desde Organizar puedes volver a grupos de ráfagas, versiones o similares, elegir la representante y deshacer agrupaciones conservando los originales.

- La recuperación del administrador se confirma en Crear cuenta con el correo y la contraseña del entorno. El restablecimiento de cuentas familiares sigue disponible desde Centro de control.
- En el navegador, los archivos, carpetas y ZIP pasan por revisión antes de incorporarse. Los ZIP se reciben por partes y se pueden retomar desde otra sesión. Los destinos opcionales y el historial de informes están disponibles en Importaciones.

- Importaciones de Takeout muestran el recorrido completo en cinco estados, destinos confirmados, el resultado por entrada paginado, la descarga privada del informe JSON y el filtro para organizar su lote.
- La importación web acepta carpetas normales y varias partes ZIP, conserva el estado recuperable y registra entradas auxiliares, incompatibles y fallidas en el informe.

- Ayuda de Photos está disponible después de iniciar sesión. Reúne en la aplicación la guía de Fotografías, álbumes, etiquetas, Organizar, importaciones y cuenta, con búsqueda local, ejemplos, atajos, preguntas frecuentes y enlaces desde cada función.

- Organizar muestra qué fotos y vídeos necesitan atención, abre los filtros en Fotografías y guarda en PostgreSQL el progreso de revisión entre sesiones. Se pueden marcar, omitir y reabrir archivos desde el visor o la selección.
- Organizar muestra los archivos revisados, el total activo y el porcentaje de avance. Las operaciones de revisión conservan los archivos confirmados y sus revisiones durante todos los lotes.
- Organizar permite revisar un periodo o filtro, avanzar después de archivar o enviar a Papelera, volver al archivo anterior y deshacer la última decisión. Las acciones de revisión, álbumes y etiquetas abarcan hasta 1.000 resultados en lotes que se pueden detener. Los selectores ofrecen destinos recientes.
- Unificados los controles y diálogos de Photos. Perfil presenta la identidad y las sesiones en filas, y Organizar, Etiquetas e Importaciones muestran listas legibles con acciones y recuentos alineados.

- La edición masiva conserva su resumen al volver a revisar pendientes. La revisión masiva y el listado de etiquetas tienen cuotas de consulta por cuenta.

- La edición individual y masiva detecta cambios de otra sesión. El borrado de etiquetas pide una confirmación del total vigente, incluidos Archivo y Papelera.
- Los reintentos de edición masiva conservan su resultado durante siete días, con límites por cuenta y depuración de resultados vencidos.
- Añadidas etiquetas privadas reutilizables para organizar y filtrar la biblioteca.
- El visor admite fechas con precisión de año, mes o día y muestra la procedencia y el historial de cambios.
- La edición masiva permite revisar los campos y el número de archivos antes de aplicar cambios. Informa conflictos y resultados por lote.
- GitHub Actions ejecuta las comprobaciones de calidad con permisos de lectura. El usuario administra las publicaciones.

## [0.3.0](https://github.com/julidiossa20/photos/releases/tag/v0.3.0) · 2026-12-06

- Alineado el plan de versiones y el seguimiento de fases.

- Álbumes evita filas repetidas al paginar durante cambios de otra sesión. El visor descarta lecturas de álbumes de una foto anterior aunque termine una asociación después de navegar.

- Álbumes incorpora carpetas virtuales, navegación por niveles, búsqueda con ubicación, vistas de cuadrícula y lista, y movimientos con confirmación.
- Una selección de la galería o una foto del visor puede añadirse a varios álbumes en una sola operación. Los álbumes ofrecen portada manual y automática.
- La migración conserva los álbumes existentes en la raíz y mantiene sus asociaciones y archivos originales. La recuperación de la jerarquía requiere la copia coordinada de PostgreSQL y el volumen multimedia.

## [0.2.0](https://github.com/julidiossa20/photos/releases/tag/v0.2.0) · 2026-12-04

- La galería principal incorpora cronología por año y mes, salto directo, portadas y cantidades reales, selector móvil y tres densidades de fotografías.
- La navegación conserva el periodo y el elemento enfocado al regresar del visor. Las fotos sin fecha forman un grupo separado.
- Las miniaturas usan un límite de peticiones separado. La galería muestra los errores de paginación y el reintento al pie de la lista.

## [0.1.1](https://github.com/julidiossa20/photos/releases/tag/v0.1.1) · 2026-12-04

- Documentado el plan de evolución y el cierre de la fase 00 con evidencias de calidad, restauración y rendimiento.
- La última importación de Takeout muestra si quedó interrumpida y permite reintentar o solicitar una cancelación desde la biblioteca.
- La búsqueda de cabecera conserva su semántica en navegadores integrados que aún no reconocen el elemento `search`.

## [0.1.0](https://github.com/julidiossa20/photos/releases/tag/v0.1.0) · 2026-12-04

Prepublicación de referencia con catálogo privado, importación de archivos y Takeout, galerías, visor, álbumes, administración de cuentas, copias portables y diseño web aprobado.
