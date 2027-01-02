# Arquitectura

```mermaid
flowchart LR
  Browser[Navegador] --> Nginx[Nginx]
  Nginx --> API[Express]
  Android[Capacitor Android] --> Nginx
  API --> DB[(PostgreSQL)]
  Web[React] --> Client[Cliente Fetch]
  Client --> Shared[Contratos Zod]
  API --> Shared
```

`apps/web/src` se lee desde `main.tsx`, que monta el router y el proveedor de sesión. Capacitor empaqueta el mismo `dist` de Vite en una WebView y aporta el puente seguro de credenciales. En desarrollo Vite ocupa el lugar de Nginx como proxy para el navegador.

| Carpeta web          | Responsabilidad                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------- |
| `components/core`    | Piezas básicas reutilizables, como botones, paneles y campos con etiqueta e indicación    |
| `components/views`   | Layout y bloques de interfaz compartidos, como encabezado y pie                           |
| `components/pages`   | Pantallas de las rutas y archivos propios, como el formulario compartido de autenticación |
| `hooks`, `store`     | Lógica React reutilizable y estado de sesión con Context                                  |
| `routes`, `services` | Mapa de URLs y acceso a rutas privadas, y conexión a la API para web y Android            |
| `styles`             | Tokens, estilos base y reglas globales de accesibilidad                                   |

`PageHeading` y `Feedback` comparten encabezados y estados entre rutas. La pantalla `/library` mantiene el formulario multimedia junto a sus estilos y reutiliza el cliente autenticado. La navegación usa enlaces semánticos y los tokens respetan el tema del sistema.

Authentication sirve el centro de ayuda web en la ruta autenticada `/auth/help`. Photos, Documents y Home enlazan a su sección en el mismo origen. Los artículos, el índice y los ejemplos se generan desde la guía Markdown. [ADR 022](adr/022-centro-de-ayuda.md)

`apps/documents-web` compila otro frontend y sirve sus rutas desde `/documents/` en el mismo origen. Comparte con Photos el cliente Fetch, los contratos y los componentes de `packages/ui`. `packages/documents-api` define las rutas, validación y reglas documentales. `apps/api` las monta en el mismo servidor Express con la sesión, el contexto familiar y el almacenamiento existentes. [ADR 026](adr/026-catalogo-documental.md)

Authentication publica `apps/auth-web` en `/auth/` y monta `apps/auth-api` para usuarios, sesiones y concesiones. Home publica `apps/home-web` en `/home/` y monta `apps/home-api` para el hogar. Photos conserva los nombres de trabajo `apps/web` y `apps/api`, que aloja el punto de composición HTTP. Los servicios comunes de identidad, HTTP y archivos se encuentran en `packages/auth`, `packages/server-core` y `packages/storage`. [ADR 027](adr/027-authentication-y-home.md)

La galería usa paginación por cursor, grupos mensuales y miniaturas. El visor usa una versión de reproducción autorizada en Mi perfil. El original por rangos está disponible en modo Administrador. La ubicación se pide solo al abrirla y requiere propiedad. Android consume los derivados con Bearer. La reproducción y las descargas nativas corresponden a su fase de sincronización.

`apps/api` es un monolito modular. `server.ts` inicializa el pool y controla el ciclo de vida HTTP, mientras `app.ts` conecta middleware, rutas y documentación. Cada módulo declara sus rutas. El controlador valida y adapta HTTP cuando esa tarea merece un archivo propio, y el servicio concentra reglas y persistencia cuando corresponde. `auth` gestiona credenciales y sesiones, `users` expone el perfil y el acceso administrativo, y `health` expone liveness y readiness. El middleware HTTP común vive en `middlewares` y OpenAPI en `docs`.

Para seguir el inicio de sesión, empieza por `LoginPage.tsx` y su `AuthForm.tsx`, continúa en `services/api.ts` y busca el endpoint en `modules/auth/routes.ts`. El controlador valida la petición y delega en el servicio. `session-transport.ts` adapta la respuesta a cookies web o tokens Android.

El repositorio de usuarios concentra la inserción idempotente que usan el registro y el seed de desarrollo. Ambos usan la misma función de hash de contraseñas. El middleware de rate limiting proporciona una respuesta HTTP común y cada punto de entrada define su propio límite.

`packages/shared` contiene esquemas y tipos portables. `packages/api-client` contiene Fetch, cookies web o cabecera Bearer, errores, timeout y coordinación de renovación. TypeORM y los secretos quedan en la API.

Los paquetes compartidos compilan primero a `dist` con exportaciones JS y tipos para Node y Vite. Los módulos crecen cuando ganan responsabilidades. `scripts/` alberga el arranque coordinado, la configuración local y el wrapper Gradle multiplataforma.

Home, Documents y Authentication usan la misma separación entre pantallas por dominio, vistas reutilizadas y composición de rutas. Home organiza calendario, recetas y movimientos bajo `components/pages`. El cliente Fetch ensambla sus dominios sobre un transporte y una sesión por instancia. Los puntos de entrada de Home, Documents y familia registran sus rutas usando el contexto y los servicios que comparten. Las hojas de Documents conservan el orden explícito de estilos de biblioteca, visor, reglas adaptables y vistas de texto y archivo.

Consulta los ADR de [npm Workspaces](adr/001-npm-workspaces.md) y [organización de web y API](adr/009-organizacion-web-api.md).

## Diseño de la biblioteca multimedia

La autorización de catálogo se aplica en vistas PostgreSQL con contexto de sesión. Cada rama de carpetas hereda las concesiones de su carpeta principal. Las vistas calculan el conjunto autorizado y lo cruzan con las referencias directas y manuales. Las consultas de agregación agrupan explícitamente sus columnas o agregan después de seleccionar la página. [ADR 024](adr/024-biblioteca-familiar-central.md)

La [visión del producto](product.md) amplía la base de cuentas a un catálogo familiar común. La API incorporará las responsabilidades multimedia por fase dentro del monolito. El [ADR 013](adr/013-almacenamiento-multimedia.md) propone un volumen privado para originales y PostgreSQL como fuente operativa del catálogo. El cliente seguirá consumiendo contratos portables mediante Fetch. La API conservará el control de acceso y la persistencia.

El motor interno de [almacenamiento](storage.md) prepara, verifica, publica y abre originales. La API verifica el volumen configurado en readiness. Consulta el diseño de [metadatos](metadata.md) e [importación](imports.md) y los criterios pendientes en el [roadmap](roadmap.md).

La API ejecuta la [extracción de metadatos](adr/014-extraccion-multimedia.md) localmente. `packages/shared` define el JSON normalizado versionado. Las etiquetas crudas se devuelven al servidor como datos privados.

El [catálogo multimedia](database.md#catálogo-multimedia) verifica propiedad antes de consultar o abrir originales. PostgreSQL conserva el estado operativo. Un reconciliador regenera las copias JSON del volumen.

La [cronología de Fotografías](adr/018-cronologia-catalogo.md) agrega meses por propietario y usa un cursor de captura para saltar a periodos sin paginar los meses intermedios.

La [revisión progresiva de Organizar](adr/021-revision-progresiva.md) conserva el estado por archivo y la posición por cuenta en PostgreSQL. Sus filtros reutilizan el catálogo de Fotografías.

La vista de administración permite seleccionar una carpeta de Takeout. El navegador envía archivos y rutas relativas a la API, que prepara los insumos por flujo y usa el mismo inventario y catálogo que la bandeja local. [ADR de importación](adr/016-importacion-takeout.md).

El [worker de procesamiento](processing.md) comparte PostgreSQL y el volumen privado con la API. Genera derivados locales y el catálogo mantiene su estado.

El estado web de Takeout se guarda en PostgreSQL. Las carpetas completas conservan un manifiesto y archivos de trabajo bajo `imports/` en el volumen privado hasta terminar. La API mantiene la coordinación mediante bloqueos consultivos de PostgreSQL. El worker prepara derivados fuera de la transacción y publica solo cuando conserva una concesión válida bajo bloqueo de fila.

Lugares separa la cartografía, la resolución de nombres y el catálogo de recuerdos. Los proveedores y sus autorizaciones se controlan en la API. MapLibre es un consumidor web de los contratos de la API compartida. El reconocedor local cruza coordenadas con polígonos y ciudades de Natural Earth. El trabajador guarda los nombres para la navegación y búsqueda. Photon es opcional para direcciones. [ADR cartográfico](adr/025-cartografia-y-geocodificacion.md)

## Índice visual y revisión de grupos

La migración 1760000049000 añade una cola de análisis, índices parciales por banda, vínculos de similitud y decisiones por biblioteca. Al migrar se encolan los trabajos preparados con huella. Los cambios de estado o huella vuelven a poner el elemento disponible en la cola. Los permisos del proceso se detallan en el archivo de concesiones de PostgreSQL. Actualizar la API y el worker después de aplicar la migración. La reversión elimina ese índice y las revisiones nuevas, de modo que requiere copia de seguridad.

Cada lote reserva hasta 32 tareas mediante FOR UPDATE SKIP LOCKED. Si la transacción falla, se liberan las reservas. En siete segmentos independientes de nueve bits, dos huellas con seis cambios como máximo comparten al menos un segmento. El índice genera candidatos y PostgreSQL comprueba la distancia sobre los 64 bits. Las huellas idénticas se encadenan para evitar guardar todas las parejas. Una huella parecida no equivale a contenido idéntico. Los orígenes se cuentan sobre el único objeto almacenado por biblioteca y SHA-256.

La revisión agrupa componentes conexos de los medios vigentes de la identidad autorizada y cuenta las siete categorías antes de seleccionar hasta diez grupos. Cada decisión usa categoría y firma de los integrantes ordenados. El cambio de miembros reactiva la propuesta. El coste de reconstruir los componentes en la API depende del número de archivos activos y de vínculos. La paginación limita la respuesta, no el tamaño del grafo en memoria.

La selección de recuerdos usa la misma clave de captura que la cronología. La hora se evalúa en el servidor con la zona de la presentación y la prioridad mayor. La API recalcula la vigencia antes de servir cada recurso especial. En el cliente se decodifica una foto por adelantado durante la reproducción y se conserva la imagen anterior mientras carga la nueva. Al cambiar de contexto de presentación se libera la caché en memoria.

[Pruebas, controles y capturas](evidence/library-analysis/README.md)
