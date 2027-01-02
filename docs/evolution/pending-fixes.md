# Correcciones diferidas

Registro único de correcciones y validaciones. Las evidencias y límites constan en la [consolidación 00–11](consolidation-00-11.md).

## Documents

- Medir lotes físicos, escaneos difíciles y documentos con decenas de páginas en el equipo de referencia. Revisar consumo transitorio e impacto en el worker de Photos.
- Completar la fidelidad de tablas, fuentes y hojas de cálculo, además del recorrido con lector de pantalla y dispositivos físicos.
- Verificar recuperación física y puesta en funcionamiento con configuración de producción tras la revisión independiente. [Ficha y evidencias de Documents](phase-12-documents.md)
- Anexos y cronología ([ADR 029](../adr/029-anexos-y-cronologia-documental.md)): aplicar `DocumentAnnexes1760000057000` sobre una copia de la base y comprobar la reversión; ejecutar la suite de integración con PostgreSQL; abrir el ZIP en el Explorador de Windows, macOS y 7-Zip con nombres acentuados; comprobar con una cuenta miembro que los anexos de principales en Papelera no se ven ni se descargan; medir `GET /periods` y el cursor con decenas de miles de documentos; probar el criterio de incorporación con una zona horaria no reconocida (se usa UTC); revisar en Chromium la biblioteca en claro y oscuro, móvil y escritorio, incluido el índice temporal, la selección por lotes y el retorno desde el visor; y revisar en Home los anexos de una factura vinculada.
- Estabilización de Documents: aplicar `DocumentAnnexUnlink1760000058000` sobre una copia de la base, comprobar su reversión y ejecutar `documents.integration.test.ts` y `relations-and-bills.integration.test.ts` con PostgreSQL; recorrer en Chromium Favoritos y Vencimientos con agrupación por fecha documental, el error con **Reintentar**, la barra de la biblioteca a 320 px y el arrastre de una carpeta de más de 5.000 archivos con **Preparar el siguiente lote**; comprobar al cambiar de cuenta o de contexto familiar que la biblioteca no muestra datos anteriores. La descarga ZIP usa el progreso nativo del navegador y la indexación muestra su estado real en el visor, sin barra compartida.
- Simplificación de Documents: comprobar en Chromium el mensaje de formato no admitido, el estado **En cola** ante `429` y el menú **Tamaño de las tarjetas**. La espera la gestiona `retryWhileBusy` de `@photos/api-client`.
- Importación documental desde el servidor ([ADR 033](../adr/033-importacion-documental-desde-el-servidor.md)): probar con un USB real montado en `TAKEOUT_INBOX` y PostgreSQL (bandeja de entrada, subcarpetas, duplicados, ZIP, archivo modificado durante la copia, disco retirado, cancelación y reanudación con el mismo `batch`); persistir el estado del trabajo si Private Server necesita consultarlo tras reiniciar la API; y añadir una pantalla en Documents si se quiere iniciar desde el navegador.

## Authentication y Home

- Repetir los recorridos de inicio de sesión, accesos, representación y enlaces directos con TLS y el proxy de referencia. Los recorridos de Chromium se ejecutaron con Vite y Docker en loopback.
- Facturas recurrentes: el propietario realizará las verificaciones en producción de recepción sin importe, documentos, pagos, idempotencia y separación por país y moneda. Esta entrega no modifica ni valida el entorno de producción.
- Completar la matriz de accesibilidad con teclado, lectores de pantalla y dispositivos físicos. Medir carga y recuperación con recursos representativos. [Ficha de Home](phase-13-home.md)
- Estabilización de Home: ejecutar con PostgreSQL `relations-and-bills.integration.test.ts` y `documents.integration.test.ts` (incluye el nuevo `PUT /bills/{id}/document`); recorrer en Chromium **Cerrar sesión**, **Facturas por periodo** a 320 px y el resumen de errores. Home no tiene importaciones ni exportaciones medibles: el CSV es una descarga directa del navegador.
- Menús por periodos: recorrer en Chromium y Android las vistas Día, Semana, Quincena y Mes en claro y oscuro, de 320 px a escritorio, con teclado y táctil; probar **Lista de compras** y **Copiar menú** con datos reales; aplicar `HomeMealMoments1760000062000` sobre una copia de la base y comprobar su reversión (los momentos nuevos vuelven a **Otro**); ejecutar `documents.integration.test.ts` con ExifTool y FFprobe (incluye el nuevo contrato de `from-meals`).
- `apps/documents-web/tests/browser-smoke.mjs` busca un botón **Anular** que ahora es una opción del menú **⋯**.

## Photos

| Identificador | Estado                | Evidencia o trabajo pendiente                                                                                                                                                  |
| ------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| F05-001       | Integrado en F10-003  | Volumen físico y tiempos de incorporación. La matriz medida usa filas sintéticas. Queda la carga de 10.000 originales representativos.                                         |
| F05-002       | Integrado en F10-003  | La suite prueba la recepción por fragmentos y la recuperación de ZIP. Quedan mediciones del disco temporal con lotes grandes.                                                  |
| F05-003       | Integrado en F10-003  | Queda medir el pico conjunto de Node, PostgreSQL y ExifTool durante una carga física sostenida.                                                                                |
| F05-004       | Pendiente justificado | La entrada web baja de 500 kB. Vite mantiene el aviso del mapa cargado a demanda. Queda medir su primer uso en equipos modestos.                                               |
| F05-005       | Resuelto              | Cada prueba de autenticación se ejecuta en una copia sintética aislada del esquema migrado.                                                                                    |
| F05-006       | Integrado en F10-004  | El ensayo lógico está ejecutado. Queda reproducir la interrupción eléctrica en un equipo de pruebas.                                                                           |
| F05-007       | Integrado en F10-005  | Chromium cubrió la pantalla de Importaciones. La suite HTTP cubrió la preparación y reanudación de lotes.                                                                      |
| F06-001       | Integrado en F10-003  | Similitudes se midió con huellas sintéticas. Queda caracterizar calidad y latencia con ráfagas y ediciones reales.                                                             |
| F06-002       | Integrado en F10-005  | La comparación web permanece en la matriz accesible. Las pruebas en WebView corresponden a F11-002.                                                                            |
| F06-003       | Resuelto              | La restauración portable verificó los grupos conservados y su representante.                                                                                                   |
| F07-001       | Integrado en F10-003  | Se midió búsqueda autorizada con 1.000 filas. Queda su escala mayor y la combinación representativa de reglas inteligentes.                                                    |
| F07-002       | Integrado en F10-005  | Queda la revisión combinada de filtros con tecnologías de asistencia en web.                                                                                                   |
| F07-003       | Resuelto              | La restauración portable preservó las reglas y resultados de un álbum inteligente.                                                                                             |
| F08-001       | Integrado en F10-003  | Se midió la agrupación por ubicación con 1.000 filas. Quedan distribuciones geográficas de mayor escala.                                                                       |
| F08-002       | Resuelto              | Chromium verificó calles, edificios, etiquetas y reintentos. [Evidencia](phase-08-places.md#puesta-en-funcionamiento).                                                         |
| F08-003       | Integrado en F10-005  | La vista de Lugares pasó en Chromium. Queda su recorrido con lector de pantalla y teclado.                                                                                     |
| F08-004       | Resuelto              | La migración de reparación permite guardar la configuración con el esquema histórico y `photos_app`. PostgreSQL reprodujo `42703` antes de migrar.                             |
| F08-005       | Pendiente justificado | El reconocimiento local funciona. La prueba de direcciones usó el contrato de Photon con un servicio de prueba. Falta validar la instancia privada del propietario.            |
| F08-006       | Pendiente justificado | Revisar las fotos históricas señaladas por el propietario y confirmar, si procede, los lotes deterministas. [Auditoría GPS](phase-08-places.md#integridad-de-coordenadas-gps). |
| F09-001       | Pendiente justificado | La exportación portable está operativa. La descarga de álbumes en ZIP64 requiere un alcance de producto específico.                                                            |
| F09-002       | Integrado en F10-004  | Se comprobó una restauración en otro catálogo y volumen sintéticos. Queda medir el tiempo con un volumen grande.                                                               |
| F09-003       | Pendiente justificado | Se comprobó SHA-256 y descarga mediante la API. Queda medir archivos grandes con el proxy del entorno de referencia.                                                           |
| F10-001       | Resuelto              | Recorridos web representativos y suite HTTP de cronología, búsqueda, organización, importaciones, Papelera, reproducción y descargas.                                          |
| F10-002       | Pendiente justificado | Verificados CSRF, sesiones, revocación, concurrencia, modo, permisos y rol restringido. Quedan TLS y proxy en el entorno de referencia.                                        |
| F10-003       | Pendiente justificado | Catálogo y permisos medidos con 100.000 filas sintéticas. Quedan más distribuciones, importaciones físicas y recursos bajo carga.                                              |
| F10-004       | Pendiente justificado | Restauración coordinada y comprobación HTTP completadas. Quedan caída eléctrica y tiempos de recuperación a gran escala.                                                       |
| F10-005       | Pendiente justificado | Queda completar la matriz con lector de pantalla y todos los recorridos de teclado. La revisión de Chromium y los cambios de interfaz se documentan en la consolidación.       |
| F11-001       | Integrado en F10-003  | La matriz mide conjuntos de referencias autorizadas y conteos de etiquetas.                                                                                                    |
| F11-002       | Trasladado a Android  | La navegación móvil web se comprobó en Chromium. Quedan reproducción, permisos y formularios en WebView físico.                                                                |
| F11-003       | Resuelto              | Centro de control en tema oscuro comprobado en Chromium. El recorrido en WebView sigue en F11-002.                                                                             |

- **Pulido web de la fase 11.** El visor incluye coincidencias autorizadas de álbumes inteligentes y el historial registra traslados con destinos. Quedan la validación con el cliente Git gráfico del propietario y los eventos indirectos cuyo origen todavía no se registra. El historial anterior conserva sus datos atribuibles.

## Pendientes para después de la consolidación web

- **Validación del servidor real.** F08-006 para diagnosticar las coordenadas históricas con autorización. F09-003, F10-002 y F10-003 para TLS, proxy, descargas, grandes volúmenes y rendimiento sostenido. Incluye la comprobación del hook en el cliente Git habitual del propietario.
- **Validación física de recuperación.** F10-004 mantiene el ensayo con volumen físico, restauración representativa y corte eléctrico.
- **Mejoras opcionales futuras.** F05-004 conserva la medición del mapa en equipos modestos. F10-005 conserva la matriz completa con lector de pantalla. Se cubrieron recorridos representativos de teclado y el árbol de accesibilidad en Chromium. F08-005 y F09-001 siguen sujetos a configurar Photon privado o decidir el alcance de ZIP64. La atribución de eventos que carecen de procedencia queda fuera del historial hasta disponer de evidencia.
- **Validaciones de Android.** F11-002 y la comprobación del Centro de control en un WebView físico quedan para la etapa posterior de Android.

## Android

- Primera ejecución de `.github/workflows/android.yml`: el código Java y el lint de Android solo se han revisado sin compilar; el trabajo de depuración debe compilar Gradle y pasar `testDebugUnitTest` en CI ([Compilación en CI](../mobile.md#compilación-en-ci)).
- Primera generación real con **Generar y publicar APK** en un equipo emparejado con Docker: imagen `Dockerfile.android`, firma por identidad, subida y verificación en el servidor. El recorrido completo todavía no se ha ejecutado de extremo a extremo.
- Evidencias en dispositivo real de la [ficha de fase](phase-12-android.md#evidencias-pendientes), incluida F11-002: instalación y actualización de la app por despliegue, dos apps en el mismo teléfono, vídeo por enlace firmado, recordatorios sincronizados y recibos vinculados.
- Comprobar en un dispositivo con Android 10+ que las fotos respaldadas y subidas conservan la ubicación GPS con el permiso de ubicación de fotos concedido (`ACCESS_MEDIA_LOCATION` y `MediaStore.setRequireOriginal`, ver [Permisos](../mobile.md#permisos)).
- Recibos pendientes de aprobación: cuando un administrador aprueba el documento, el vínculo no se completa solo; hay que tocar **Reintentar vínculo**. Evaluar vincularlo automáticamente tras la aprobación.
- La identidad Android (`android_identity`) y los vínculos de recibos (`link_kind`, `link_id`) no están en la copia portable por biblioteca, solo en la copia coordinada de PostgreSQL. Evaluar incluirlos o documentar la exportación de la identidad como paso obligatorio.
- Emitir `426 Upgrade Required` desde la API para clientes incompatibles; la app ya lo interpreta, pero hoy solo actúa `minSupportedVersionCode`.
- Capturas de la [guía de usuario de Android](../user-guide/android.md) con datos sintéticos, incluida la sección para administradores.

## Correcciones funcionales e importación local

- **Validación en ejecución (PH-3 a PH-6).** Ninguna corrección de este bloque se ha confirmado en ejecución. Quedan los recorridos indicados en [consolidación](consolidation.md) y aplicar la migración `MediaProcessingRecovery1760000056000` sobre una copia de la base.
- **Importación local · progreso.** El historial de Photos muestra recuentos por resultado, pero no bytes transferidos, velocidad ni tiempo estimado. Tampoco existe pausa: se puede cancelar y reintentar conservando lo confirmado.
- **Importación local · destino.** El trabajo se incorpora a la biblioteca de la cuenta configurada en `TAKEOUT_INBOX_OWNER`. Elegir otra biblioteca autorizada y enviar a revisión pendiente quedan para una fase posterior.
- **Importación local · límites.** Se mantienen 50.000 entradas, 128 GiB por trabajo y 2 GiB por entrada, y solo JPEG, PNG y MP4. Un disco mayor se importa por carpetas. Evaluar trabajos por lotes automáticos y más formatos.
- **Importación local · permisos ext4.** Los discos ext4 conservan sus permisos Unix y el contenedor (uid 1000) no lee archivos privados de su propietario. Evaluar un montaje con `idmap` o una advertencia previa al análisis.
- **Importación local · desconexión.** Retirar el disco con un trabajo activo deja lecturas fallidas. Private Server no sabe si Photos está leyendo el disco; solo lo detecta cuando `umount` indica que está ocupado. Evaluar una consulta interna de trabajos activos antes de desmontar.
- **Importación local · propagación.** El montaje `rslave` requiere que `/` tenga propagación compartida (predeterminado con systemd). Verificarlo en el Samsung.
- **Mapa unificado (MAP-1).** Pendiente de aprobación: uso de la instancia pública de Photon para búsquedas manuales, alojamiento de Photon privado y OpenFreeMap como opción predeterminada. [ADR 025](../adr/025-cartografia-y-geocodificacion.md#propuesta--mapa-unificado-pendiente-de-aprobación)

## Mapas: mejoras posibles (solo plan)

Sobre la tecnología actual (MapLibre GL, marcadores HTML agrupados por `place-marker.ts`, estilo local o OpenFreeMap con consentimiento y geocodificación opcional). No hay código asociado; cada punto requiere aprobación.

- Agrupar en el servidor o con una capa GeoJSON con `cluster: true` en lugar de marcadores DOM cuando haya miles de lugares, para reducir el coste de pintar y mover el mapa en móviles modestos.
- Cargar los lugares por ventana visible (límites y zoom) con caché por teselas en lugar de la lista completa.
- Aplicar al estilo local y a los controles los tokens del sistema de diseño (ADR 032), incluido el color de los iconos de zoom en modo oscuro, sin cambiar la lógica del mapa.
- Mostrar en el panel lateral una tira de miniaturas del grupo elegido y abrir el visor en la misma posición al volver.
- Filtrar por periodo con la misma cronología de la biblioteca y recordar el último encuadre por persona.
- Revisar accesibilidad: navegación por teclado entre grupos, anuncio del número de fotos y alternativa en lista para lectores de pantalla.
- Medir el primer uso del fragmento del mapa cargado a demanda (F05-004) antes y después de estas mejoras.

## Asistente de presentaciones y sistema de diseño

- Ejecutar la integración con PostgreSQL de `POST /presentations/matches`, `/matches/all` y `/sort` con datos representativos, incluido el límite de 1000 coincidencias y fotos con fecha parcial. [ADR 032](../adr/032-sistema-de-diseno-y-criterios-de-presentacion.md)
- Recorrer en Chromium el asistente, la edición individual y la presentación en claro y oscuro a 320, 360, 768, 1280 y 1600 px, con teclado y lector de pantalla, y comprobar que no hay desplazamiento horizontal.
- Aplicar las primitivas compartidas a Documents y Home (los tokens ya se heredan) (los módulos de `apps/web` ya usan tokens de radio, color, sombra y capa). Quedan sin unificar en primitivas los botones con estilo de lista de algunas vistas, como la rejilla de grupos de Sugerencias y los segmentos de la cronología.

## Estabilización de Photos

- La cola de cargas reintenta `UPLOAD_BUSY` durante un máximo de 10 minutos con la espera de `Retry-After` (1–30 s). Comprobar en Chromium con tres pestañas subiendo a la vez.
- Perfil de administración con Photos por defecto ([ADR 034](../adr/034-photos-por-defecto-en-el-perfil-de-administracion.md)): ejecutar con PostgreSQL `apps/api/tests/documents.integration.test.ts`, que cubre el recorrido perfil → modo Administrador → asignaciones.
- Ejecutar con PostgreSQL `apps/api/tests/presentations.test.ts` completo y recorrer en Chromium el guardado de una presentación existente, la sugerencia anual y los errores por campo a 320 px.
- Los trabajos de procesamiento fallidos no se reintentan solos; el Centro de control los reintenta por archivo o todos a la vez. Medir la regeneración de la cola con bibliotecas grandes.
- `auth-web` queda fuera de esta pasada de diseño porque pertenece al agente de autenticación; revisar su rejilla de inicio de sesión a 320 px.
