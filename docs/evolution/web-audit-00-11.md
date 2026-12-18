# Auditoría web de Photos · fases 00–11

## Resumen ejecutivo

La revisión empezó en `develop` con el árbol limpio. La línea base compilaba y las 107 pruebas rápidas pasaban. El recorrido aislado encontró fallos en el límite del proxy para edición masiva, en el ensayo de restauración, en tres pantallas de cuenta y al salir de Lugares. Se corrigieron esas rutas y se redujo el JavaScript inicial cargando Álbumes y Perfil al entrar.

El entorno de trabajo incluyó Nginx, Express, worker y PostgreSQL 18 en un proyecto Compose propio, con otro proyecto para los ensayos de recuperación. Los datos multimedia y las cuentas se generaron para las pruebas. Git se consultó en modo de solo lectura y los servicios de la instalación existente quedaron fuera del ensayo.

## Inventario comprobado

| Área                                  | Evidencia actual                                                                                                                                                                                                                                            |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base técnica y arranque               | Imágenes de API, web, worker y herramientas construidas. Configuraciones base, local, preproducción y producción validadas con variables sintéticas. Arranque desde PostgreSQL vacío con comprobaciones de salud.                                           |
| Cuentas y sesiones                    | Registro y confirmación de solicitud, aprobación, contraseña temporal, acceso posterior, cierre e invalidación desde el navegador y la API. Integración de revocación, expiración, renovación concurrente, suspensión, limitación y CSRF.                   |
| Cronología, carpetas y álbumes        | Galería y cronología en navegador y API. Creación de carpeta principal, subcarpeta y álbum mediante HTTP. Pruebas SQL de ciclos, movimientos, portadas y paginación.                                                                                        |
| Etiquetas, metadatos y organización   | Edición y búsqueda del título de un original importado en el entorno web. Integración de metadatos, etiquetas, selección, revisión, cambios por lotes y conflictos de revisión. Nginx comprobado con un cuerpo de edición que supera 16 KiB.                |
| Importaciones y similares             | Dos aportaciones entraron por Nginx, pasaron por moderación y se procesaron. Las suites cubren ZIP, Takeout, fallos y reintentos, concurrencia, cuota y comparación de grupos. El ensayo coordinado importó PNG, MP4 y un JSON Takeout.                     |
| Búsqueda y Lugares                    | Consulta autenticada por texto y ruta de Lugares en navegador. Integración de filtros, álbumes inteligentes, correcciones GPS, agrupaciones, ubicación y miniaturas según el permiso.                                                                       |
| Originales, almacenamiento y Papelera | SHA-256 de una foto y un vídeo descargados de la API. El navegador reprodujo el vídeo. La suite comprobó archivo y restauración, Papelera, inventario, volumen ausente y manipulación de un original en laboratorio.                                        |
| Familia y moderación                  | Aportaciones y aprobación, permiso heredado, favoritos personales, solicitud de retirada, ocultación y revocación de miniatura en el entorno web. Integración con `photos_app`, incluyendo enlaces directos, permisos de organización y casos concurrentes. |
| Selector administrativo               | Sesión del familiar comparada con representación en galería, cronología, álbumes, aportaciones y solicitudes. Cambio de modo, recarga y sincronización entre pestañas. Integración de contexto obsoleto y atribución de escrituras.                         |
| Centro de ayuda                       | Portada integrada, búsqueda y enlaces comprobados en las pruebas de rutas. La guía de cuenta y el artículo de familia describen los controles observados. Vite valida referencias y fragmentos internos del contenido integrado al compilar.                |

## Hallazgos y resolución

| ID     | Prioridad | Causa y reproducción                                                                                                                                                                                                                        | Corrección y comprobación                                                                                                                                                                                                                                                          |
| ------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WEB-01 | P1        | Nginx aplicaba 16 KiB a `/api/v1/media/metadata/batch`, mientras Express ya aceptaba 32 KiB. Un cuerpo JSON válido de 21.600 bytes recibía HTTP 413 antes de llegar al endpoint.                                                            | Límite de 32 KiB en la ruta exacta de `infrastructure/nginx/default.conf`. Peticiones autenticadas por el proxy con el cuerpo válido y con otro superior al límite.                                                                                                                |
| WEB-02 | P1        | Al seguir el ensayo documentado en una base vacía, el registro devolvía 403. El guion dependía de una cuenta y un catálogo personal anteriores al modelo familiar y tampoco cumplía la precondición de revisión en la edición de metadatos. | `recovery-rehearsal.ts` activa al administrador, usa el catálogo de mantenimiento, importa con atribución y comprueba la restauración con sesiones nuevas y permiso de carpeta.                                                                                                    |
| WEB-03 | P2        | Al iniciar sesión con una clave temporal, `RequireSession` mostraba un formulario de 390 px pegado al borde en un viewport de 390 px.                                                                                                       | Reutiliza `AuthLayout`, `Panel` y `PasswordChangeForm`. La prueba de ruta verifica el bloqueo previo a la biblioteca y el mínimo de 12 para cuentas que requieren contraseña administrativa. El formulario medido quedó centrado, con 301 px de ancho y margen izquierdo de 45 px. |
| WEB-04 | P2        | Mis aportaciones y solicitudes usaba botones secundarios con el mismo estilo y trataba las páginas aún sin cargar como si no existieran resultados.                                                                                         | Reutiliza `Tabs`, separa el filtro, da acceso por teclado y muestra un estado vacío preciso. La carga adicional se bloquea mientras hay una petición en curso.                                                                                                                     |
| WEB-05 | P2        | El nombre completo podía quedar cortado en el selector nativo al representar a una persona, especialmente en móvil.                                                                                                                         | La cabecera muestra el nombre completo y el diálogo muestra nombre y correo de la cuenta seleccionada. El cambio conserva el identificador de contexto y los controles de sesión del titular.                                                                                      |
| WEB-06 | P2        | Álbumes y Perfil formaban parte de la entrada web aun cuando la visita empezaba en otra ruta.                                                                                                                                               | Carga diferida con los mismos patrones de otras vistas. Vite separa ambos paquetes y las pruebas acceden mediante sus rutas habituales.                                                                                                                                            |

La limpieza eliminó reglas de tamaño duplicadas del formulario de acceso y sustituyó los botones de actividad por las pestañas compartidas. Se conservaron los límites del monolito modular, del cliente Fetch y de las vistas de autorización de PostgreSQL. Las correcciones de esta intervención no requirieron migraciones ni dependencias nuevas.

**WEB-07 · P1.** Al cambiar de Lugares a Perfil durante una actualización del mapa, el evento de encuadre usaba la ruta anterior y podía devolver a la persona a Lugares. `PlacesPage.tsx` comprueba la ubicación actual antes de actualizar la URL. El caso se reprodujo al pasar del mapa a Perfil durante la carga, se fijó con una regresión en `PlacesPage.test.tsx` y la matriz Chromium pasó tras el cambio.

**WEB-08 · P2.** Con 100.000 registros y un permiso sobre 75.001, galería, búsqueda y cronología tardaban varios segundos. El plan mostraba que la vista de trabajos volvía a calcular el conjunto autorizado que ya había filtrado la vista multimedia. Las consultas de catálogo y cronología unen el estado de procesamiento por biblioteca e identificador a las filas autorizadas, con la misma condición de publicación. La integración con `photos_app` comprueba la cronología antes de aprobar la aportación, después de publicarla y desde una cuenta sin acceso a las carpetas.

La comprobación de WEB-01 devolvió **HTTP 200** para una edición real sobre un original sintético, con 21.601 bytes y revisión vigente. Un cuerpo superior a 32 KiB siguió devolviendo **HTTP 413**. El ensayo obtuvo el identificador de operación y la revisión con `POST /api/v1/media/metadata/review`, aplicó una descripción mediante `POST /api/v1/media/metadata/batch` y usó espacios de JSON para alcanzar el tamaño exacto.

## Diseño y navegadores

Chromium comprobó el ancho de página en las seis vistas de Fotografías, Álbumes, Lugares, actividad familiar, Perfil y Ayuda. Pasaron 84 combinaciones de estas vistas con temas claro y oscuro y resoluciones de 1920 × 1080, 1440 × 900, 1366 × 768, 1024 × 768, 768 × 1024, 390 × 844 y 360 × 800. Pasaron otras 28 combinaciones a 1920 y 390 píxeles en Centro de control, Importaciones, Organizar, Etiquetas, Almacenamiento, Archivo y Papelera.

Chromium, Firefox y WebKit completaron el recorrido focalizado de contraseña temporal, selector, recarga, dos pestañas, ayuda y cierre de sesión. La navegación por teclado de la actividad familiar incluyó el cambio de pestaña con flecha derecha. Chromium abrió el artículo de cuenta desde una búsqueda sin tildes. Las rutas de archivo de los enlaces locales se comprobaron en 78 documentos Markdown.

- [Contraseña temporal en móvil oscuro](../evidence/web-audit/contrasena-movil-oscuro.png)
- [Actividad familiar en móvil oscuro](../evidence/web-audit/actividad-movil-oscuro.png) y [escritorio claro](../evidence/web-audit/actividad-escritorio-claro.png)
- [Selección de cuenta en escritorio claro](../evidence/web-audit/selector-escritorio-claro.png) e [identidad efectiva en móvil oscuro](../evidence/web-audit/identidad-movil-oscuro.png)

## Recuperación, PostgreSQL y rendimiento

Se generó un dump nuevo, se restauró con `pg_restore --exit-on-error` en la base vacía `photos_restore` y se copió el directorio multimedia a otro destino. Se repitió la restauración en otro proyecto Compose con su propio contenedor PostgreSQL, usando solo el dump y el archivo del volumen copiados del origen. La comparación verificó el catálogo de exportación, el álbum, sus dos originales, el acceso familiar heredado, el favorito personal, la etiqueta y los metadatos editados. Rechazó la descarga anónima, devolvió bytes parciales con Range y regeneró las miniaturas y vistas previas en la copia. [Procedimiento reproducible](../backup.md#ensayo-reproducible-con-datos-sintéticos)

La entrada web medida con Vite 8.4.1 pasó de **503,85 a 495,06 kB** minificados y de **154,34 a 152,15 kB** comprimidos con gzip. El código de MapLibre sigue cargando al entrar en el mapa y conserva el aviso de tamaño. El tiempo de navegación queda sin medición comparativa.

La medición de catálogo se ejecutó después del ensayo, sobre registros sintéticos y una página de 50 resultados. Se calentó cada operación y se tomaron 15 muestras de latencia de Node y PostgreSQL. La búsqueda coincidía con aproximadamente el 10 % de las filas. Los registros de escala no tenían archivos físicos ni permisos familiares representativos.

| Registros | Galería mediana / p95 | Búsqueda mediana / p95 |
| --------: | --------------------: | ---------------------: |
|     1.000 |        2,57 / 3,48 ms |        5,73 / 15,60 ms |
|    10.000 |        2,16 / 2,95 ms |         4,63 / 5,93 ms |
|   100.000 |        2,48 / 3,23 ms |         4,93 / 6,19 ms |

La primera siembra de 90.000 filas en una sola sentencia agotó el timeout existente. El guion carga ahora hasta 5.000 filas por sentencia. `EXPLAIN ANALYZE` ejecutó la primera página representativa en 0,474 ms y usó el índice de orden del catálogo. La corrección afecta a la preparación del ensayo. El plan observado no justificó cambiar los índices de producción. [Guion de medición](../../apps/api/tests/catalog-benchmark.ts)

En un segundo ensayo se añadieron referencias directas a tres de cada cuatro registros sintéticos del catálogo de 100.000 filas, bajo la raíz de la cuenta `recovery-member@example.test` del ensayo de restauración. Se midieron las funciones de catálogo y cronología con el contexto de lectura familiar en PostgreSQL. Las cifras son medianas de cinco muestras tras una ejecución de calentamiento. La cronología contó las mismas 75.001 filas antes y después. Los tiempos pueden variar con el contenedor y las tareas concurrentes del equipo.

| Operación familiar     |       Antes |     Después |
| ---------------------- | ----------: | ----------: |
| Galería, 50 elementos  | 3.355,64 ms | 2.410,83 ms |
| Búsqueda, 50 elementos | 3.845,59 ms | 2.861,55 ms |
| Cronología, conteo     | 3.194,73 ms | 1.727,02 ms |

El plan original escribía datos temporales. Probar 16 MiB de `work_mem` en la transacción evitó esas escrituras y solo redujo el plan representativo de 3.926 a 3.765 ms. La optimización aplicada conserva la configuración de memoria. Una observación en reposo mostró 94,3 MiB para la API, 30,1 MiB para el worker, 19,2 MiB para PostgreSQL y 5,7 MiB para Nginx en el proyecto web independiente.

## Seguridad y comprobaciones

Se contrastó la autorización por recurso y por petición con la guía de OWASP. La prueba familiar usa los privilegios publicados para `photos_app` y cubre cambios de carpeta, límites de alcance y de rol, miniaturas, originales, perfiles y administración de sesiones. Se comprobó el transporte de cookies y CSRF en las suites HTTP. `npm audit` y `npm audit --omit=dev` devolvieron cero avisos para el lockfile consultado. [Autorización en OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)

| Comprobación                                                                 | Resultado                                                                                                  |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `npm run test:quick`                                                         | 107 pruebas de línea base y 109 después de los cambios.                                                    |
| `docker compose --profile test run --rm -T tools npm test -- --maxWorkers=1` | 168 pruebas finales en 25 archivos, con PostgreSQL 18 y herramientas de metadatos. La línea base tuvo 166. |
| `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build` | Comprobaciones del monorepo.                                                                               |
| `docker compose config --quiet`                                              | Base, local, preproducción y producción con archivos de entorno sintéticos.                                |
| `docker compose build`                                                       | API, worker, web y herramientas en el entorno independiente.                                               |

La primera ejecución completa, con construcciones simultáneas y el paralelismo predeterminado de Vitest, tuvo fallos de tiempo y avisos de React. Durante la medición de escala coincidió otra ejecución con un timeout en la prueba de extracción de vídeo. El cierre aislado con un worker ejecutó la suite completa, incluidas las comprobaciones de concurrencia dentro de cada caso. CI conserva formato, lint, tipos, PostgreSQL 18, pruebas y compilación.

Los cambios se concentran en las consultas de catálogo, la configuración de Nginx, las rutas y pantallas web, las pruebas y los guiones de recuperación y medición. La documentación actualizada abarca seguridad HTTP, respaldo, fase activa y los artículos de cuenta y familia. Se añadieron este informe y cinco capturas.

## Límites y siguiente revisión

Quedan por caracterizar la carga física sostenida con miles de archivos, el mapa en equipo modesto, la latencia familiar con distribuciones representativas a gran escala y métricas de CPU, RAM y disco bajo concurrencia. Los ensayos de interrupción didácticos cubren cancelación, cuota, fallos de procesamiento, ausencia de volumen y recuperación de trabajos. Sigue pendiente un ensayo físico de corte de energía y almacenamiento lleno, una recuperación de gran volumen y la verificación de proxy externo, TLS y permisos en el servidor de referencia. La matriz de accesibilidad con lector de pantalla y zoom necesita revisión independiente. [Registro único](pending-fixes.md)

Carpetas y permisos heredados, identidad efectiva, integridad SHA-256, almacenamiento, historial, aportaciones, búsqueda, Papelera y respaldo coordinado son mecanismos existentes que pueden servir a la gestión documental. La admisión y extracción actuales están especializadas en imágenes y vídeo. El visor, los derivados, la detección de duplicados y la búsqueda por contenido necesitarán evaluar formatos y riesgos específicos antes de ampliar contratos. El plan maestro vigente enumera Android como fase 12 y debe reconciliarse con la intención de priorizar gestión documental mediante una decisión del propietario.

El resultado queda preparado para **revisión técnica independiente**. La autorización de la fase siguiente y el cierre integral quedan sujetos a revisar las evidencias y decidir los pendientes de escala, recuperación física y accesibilidad.
