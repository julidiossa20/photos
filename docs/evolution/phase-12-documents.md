# Fase 12 · Documents

## Estado

Implementación autorizada sobre `develop` después de la publicación de Photos v1.0.0 (`b47d154`). Documents usa ahora el acceso explícito de Authentication. Las evidencias de esta ficha se obtuvieron antes de incorporar Authentication y Home y se deben comprobar de nuevo en el conjunto integrado.

## Arquitectura y permisos

| Ubicación                                | Responsabilidad                                                                                       |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `apps/documents-web`                     | Biblioteca, carga, organización y visor con rutas y compilación propias en `/documents/`.             |
| `packages/documents-api`                 | Rutas y reglas documentales, validación de formatos, búsquedas, moderación y descargas.               |
| `apps/api`                               | Composición de la API HTTP, sesión, CSRF, ámbito familiar, almacenamiento y coordinación de trabajos. |
| `packages/ui`                            | Botones, panel, diálogo, campo, iconos, feedback, tema y selector consumidos por ambos frontends.     |
| `packages/shared`, `packages/api-client` | Contratos y cliente Fetch compartidos.                                                                |
| `infrastructure/documents`               | Procesador local aislado y sin red.                                                                   |

Las carpetas principales determinan la audiencia de sus subcarpetas. Una carpeta nueva empieza sin concesiones familiares. En modo Administrador hay acceso general y moderación. En Mi perfil y al representar a una persona se aplican los permisos y favoritos de la cuenta efectiva. El historial conserva ambas identidades. Consultar y Organizar permiten descargar documentos publicados autorizados. Las operaciones administrativas de Photos conservan sus requisitos de acceso.

Authentication controla la entrada a Documents con una concesión explícita por familiar. Las personas administradoras conservan su propio acceso. La representación usa las aplicaciones concedidas a la persona representada y requiere además las autorizaciones habituales de carpeta. [Identidad central](../adr/027-authentication-y-home.md)

La migración `1760000031000` separa los árboles mediante `album_folders.application`, asigna `photos` a las carpetas existentes y protege las referencias con claves compuestas y controles de tipo. Crea `documents`, `document_favorites`, `document_removals`, `document_history` y `document_processing`. Las vistas de ámbito familiar filtran publicaciones, aportaciones y resultados de búsqueda. Un JPEG incorporado en cada aplicación tiene dos entradas independientes y una sola copia física en `media_objects`. Cuota, inventario de originales y reconciliación reconocen ambas referencias. [ADR 026](../adr/026-catalogo-documental.md)

## Contratos

| Ruta relativa a `/api/v1/documents`                              | Uso                                                                                                                       |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `GET /`                                                          | Lista de 30 elementos con siguiente desplazamiento. Filtra por vista, destino, texto, formato, etiqueta, fechas y tamaño. |
| `GET /folders`, `POST /folders`, `PATCH /folders/{id}`           | Árbol autorizado, alta, cambio de nombre, descripción o padre.                                                            |
| `POST /upload`                                                   | Cuerpo binario con destino opcional y recorrido opcional. Sin destino usa la bandeja.                                     |
| `GET /{id}`, `PATCH /{id}`, `PATCH /batch`                       | Ficha, edición y acciones individuales o atómicas sobre una selección.                                                    |
| `GET /{id}/history`, `GET /{id}/original`, `GET /{id}/pages/{n}` | Historial, descarga y página autorizada con caché privada desactivada.                                                    |
| `GET /periods`                                                   | Recuento mensual del criterio cronológico con los mismos filtros que la lista.                                            |
| `GET /{id}/annexes`, `PUT /{id}/annexes/order`                   | Anexos autorizados de un documento principal y cambio de su orden.                                                        |
| `PATCH /{id}/annexes/{annex}`                                    | Tipo y etiqueta de un anexo.                                                                                              |
| `POST /{id}/annexes/{annex}/detach`                              | Desvinculación a la bandeja de entrada o conversión en documento independiente.                                           |
| `GET /{id}/bundle.zip`                                           | Documento principal y anexos descargables en un ZIP generado en streaming.                                                |
| `GET /{id}/links`, `POST /{id}/links`                            | Relaciones bidireccionales con tipo y nota; alta, edición y retirada.                                                     |

Con `order=date` y `criterion`, `GET /` devuelve páginas de 60 elementos con cursor opaco (`nextCursor`) y el periodo de cada documento; `from=AAAA-MM` o `from=none` fija el punto de partida. `POST /upload` acepta `annexOf` y `annexKind` para crear anexos, y `PATCH /batch` admite `addTags`. [ADR 029](../adr/029-anexos-y-cronologia-documental.md)

Sin `folder`, `POST /upload` guarda el documento en la carpeta principal «Bandeja de entrada» con `mode=inbox`; la primera carga de una cuenta administradora la crea y una cuenta sin acceso recibe `409 DOCUMENT_INBOX_UNAVAILABLE`. `mode=folder` sigue exigiendo destino. `batchLabel` es texto libre de hasta 255 caracteres sin controles, por lo que admite fechas con barras. `POST /{id}/links` recibe `action` (`add`, `edit` o `remove`), `target`, `kind` y `note` de hasta 1000 caracteres, y exige poder organizar ambos documentos; los anexos no se relacionan. [ADR 030](../adr/030-subida-sin-destino-y-relaciones.md)

Las operaciones de escritura usan CSRF y vuelven a comprobar la vigencia del contexto dentro de la transacción. Las vistas previas y búsquedas se limitan a recursos visibles. Las descargas de originales se envían como adjuntos. El catálogo conserva los originales durante ediciones, Archivo y Papelera.

## Formatos

| Formato                                    | Conservación y descarga    | Miniatura y visor                    | Texto indexado                           |
| ------------------------------------------ | -------------------------- | ------------------------------------ | ---------------------------------------- |
| PDF                                        | Sí                         | PNG por página con Poppler           | Texto nativo y OCR de páginas escaneadas |
| JPEG, PNG                                  | Sí                         | Imagen                               | OCR con Tesseract                        |
| DOCX, XLSX, PPTX                           | Sí                         | Conversión local a PDF y páginas PNG | Texto de la conversión                   |
| ODT, ODS, ODP                              | Sí                         | Conversión local a PDF y páginas PNG | Texto de la conversión                   |
| TXT, CSV en UTF-8                          | Sí                         | Ficha y descarga                     | Extracción directa                       |
| TIFF, DOC, XLS, PPT y variantes con macros | Fuera de la lista admitida | —                                    | —                                        |

Se validan tamaño, firma y contenido básico. Para Office se revisan el paquete, los tipos internos, las entradas, la expansión y las rutas de macros y objetos incrustados. Los PDF que superan la validación básica pero fallan en Poppler conservan su descarga. LibreOffice usa un perfil efímero con el nivel máximo de bloqueo de macros. Poppler, Tesseract y LibreOffice se instalan de Debian Bookworm, con licencias de sus distribuciones y sin dependencias npm o servicios externos adicionales para esos tres motores. [Poppler](https://packages.debian.org/bookworm/poppler-utils) · [Tesseract](https://packages.debian.org/bookworm/tesseract-ocr) · [LibreOffice](https://packages.debian.org/bookworm/libreoffice) · [Aislamiento de renderizado](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Document_and_Media_Rendering_Cheat_Sheet.html)

## Procesamiento y recursos

El renderizador no tiene conexión de red, credenciales ni montaje de originales. Procesa una copia temporal por turno. El perfil Compose limita una CPU, 768 MiB de RAM, 96 procesos y 384 MiB en `/tmp`. El worker valida los derivados antes de publicarlos. El navegador carga una página al abrirla y una primera imagen diferida en la biblioteca.

La carga admite hasta 50 MiB y TXT o CSV hasta 8 MiB. El procesamiento admite hasta 100 páginas, OCR de PDF en las primeras 20 sin texto nativo y hasta 128 Ki caracteres de texto indexado. El plazo local es de 150 segundos. Si un procesador falla, el original publicado sigue disponible y una cuenta con permiso de organización puede reintentar.

El piloto sintético en Debian Bookworm midió 0,10 s y 21,2 MiB de RSS para rasterizar un PDF de una página, 0,41 s y 58,3 MiB para OCR de su imagen y 1,29 s y 214,8 MiB para convertir un DOCX. La imagen local del procesador integrado declaraba 1.038.250.376 bytes. El ensayo de navegador preparó un PDF de dos páginas en unos cuatro segundos con un worker libre, incluidos los intervalos de consulta. Son mediciones puntuales de desarrollo.

## Validación y alcance pendiente

En la estabilización de `develop`, Chromium verificó la carga múltiple, la descarga y los favoritos desde el mismo origen de Authentication, Photos y Home. El worker de Compose completó OCR en JPG y PDF y extracción de texto en DOCX con datos sintéticos. Los ensayos de copia integral y portable conservaron el SHA-256 de los originales y recuperaron el texto indexado.

- PostgreSQL 18 verificó la instalación con un inicio de sesión real como `photos_app`, la disponibilidad con concesiones incompletas, la revocación, las descargas, la separación de catálogos y la atribución durante la representación. La actualización aislada desde el esquema de v1.0.0 conservó los identificadores y referencias de una carpeta y un original de Photos.
- Chromium comprobó la sesión compartida, la carga múltiple, la descarga, favoritos y ayuda. Se verificó el ancho de ambas aplicaciones en 1920 × 1080, 1440 × 900, 1366 × 768, 768 × 1024, 390 × 844 y 360 × 800, en claro y oscuro.
- El ensayo coordinado restauró una foto, un vídeo y dos documentos en otra base y directorio. Verificó las cuatro huellas SHA-256, el acceso heredado de la cuenta familiar, las etiquetas y el historial de Documents y la regeneración de los derivados multimedia de Photos. El tramo de verificación tardó 3,05 s con el volumen sintético.
- [Ayuda integrada](../user-guide/documents.md), [despliegue](../deployment.md) y [recuperación coordinada](../backup.md#copia-coordinada).
- Capturas sintéticas del [visor PDF](../evidence/documents/visor-claro.png) y la [biblioteca móvil](../evidence/documents/biblioteca-movil-oscura.png).
- La exportación portable v1 continúa dedicada al catálogo fotográfico. La copia coordinada existe para recuperar íntegramente ambos catálogos y sus permisos.
- Se mantuvieron las carpetas como mecanismo de organización. Las colecciones requerirían un modelo de referencias con autorización por documento y una experiencia propia.
- Los reintentos conservan identificadores de carga en la pestaña para la misma sesión efectiva. Para continuar tras recargar, vuelve a elegir los archivos. La aplicación verifica el contenido en el servidor y reutiliza las incorporaciones ya confirmadas.
- Quedan la fidelidad ofimática exhaustiva, la revisión con lector de pantalla, la evaluación con volúmenes domésticos representativos y las validaciones de recuperación física y producción. [Registro de validaciones pendientes](pending-fixes.md)
- Antes de la integración del ecosistema, la suite de PostgreSQL, metadatos y web pasó con 170 pruebas en Windows. El corte posterior incorpora nuevas rutas y permisos, cuya validación queda pendiente.

La prueba de navegador usa Playwright como dependencia de desarrollo. Para repetirla, instala Chromium con `npm exec -- playwright install chromium`, arranca una instalación sintética en loopback y configura `PHOTOS_BROWSER_ORIGIN`, `PHOTOS_BROWSER_ADMIN_EMAIL` y `PHOTOS_BROWSER_ADMIN_PASSWORD` con su puerto y cuenta `@example.test`. Ejecuta `npm run test:browser -w @photos/documents-web`. La prueba incorpora archivos de ejemplo en esa instalación.
