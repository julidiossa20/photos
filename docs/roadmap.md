# Roadmap

## Evolución funcional

El [plan maestro de evolución](evolution/master-plan.md) fija las fases y versiones objetivo. El [seguimiento de fases](evolution/progress.md) registra el estado del desarrollo. La numeración que sigue conserva el historial de la base multimedia original.

## Plan de la biblioteca multimedia

La tabla de entregas conserva los objetivos del plan maestro. La [auditoría de cobertura](#auditoría-de-cobertura) distingue lo comprobado, el alcance parcial y las tareas abiertas. La [arquitectura](architecture.md#diseño-de-la-biblioteca-multimedia) enlaza las decisiones de implementación.

| Fase                            | Entrega                                                                                                        | Criterio de aceptación                                                                                                                    |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 0 · Diseño                      | Visión, almacenamiento, metadatos, importación, recuperación y ADR.                                            | Diseño compatible con la base actual, referencias verificadas y aprobación del usuario.                                                   |
| 1 · Almacenamiento              | Raíz privada, copia por flujo, SHA-256, detección inicial, publicación exclusiva y recuperación de temporales. | Guardar y recuperar JPEG, PNG y MP4, preservar bytes ante fallos y concurrencia, rechazar rutas y montajes inválidos.                     |
| 2 · Metadatos                   | Contrato Zod v1 y extracción local de JPEG, PNG y MP4.                                                         | Normalizar fechas, zonas, ubicación, orientación y pistas. Conservar candidatos, campos ausentes y etiquetas originales.                  |
| 3 · Catálogo                    | Persistencia, fuentes, deduplicación, listado, detalle, acceso privado y sincronización de JSON.               | PostgreSQL dedicado verifica propiedad, paginación, acceso parcial por HTTP Range y recuperación ante fallos entre disco y base.          |
| 4 · Google Takeout              | ZIP64, carpetas, múltiples partes, simulación y reanudación.                                                   | Asociar JSON con Unicode y variantes, reportar faltantes y ambigüedades, reanudar sin duplicar y rechazar archivos comprimidos inválidos. |
| 5 · Archivos sueltos            | Importación de imágenes y vídeos desde el flujo de subida.                                                     | Los archivos sueltos comparten catálogo, metadatos y deduplicación con Takeout. Los límites y errores son verificables.                   |
| 6 · Procesamiento               | Miniaturas, vistas previas y versiones necesarias en segundo plano.                                            | Derivados con orientación correcta, límites de recursos, reintentos y regeneración tras reinicios.                                        |
| 7 · Interfaz base               | Sistema visual responsive en React y CSS nativo.                                                               | Temas, estados de interfaz, foco y navegación accesibles en escritorio y móvil.                                                           |
| 8 · Galería y visor             | Cronología, cursor, miniaturas, reproducción, descarga y detalles.                                             | Fotografías y vídeos se visualizan progresivamente. El visor funciona con teclado y en móvil y distingue fechas desconocidas.             |
| 9 · Administración              | Importaciones, selección, edición, favoritos, archivo y papelera.                                              | Ediciones conservan los originales. Restauración y borrado verifican permisos, confirmación y referencias.                                |
| 10 · Álbumes                    | Creación, membresías, portadas y agrupaciones.                                                                 | Una foto se puede añadir a varios álbumes. Eliminar un álbum conserva sus elementos.                                                      |
| 11 · Búsqueda y lugares         | Filtros combinables, texto y ubicación mediante PostgreSQL.                                                    | Consultas autorizadas y eficientes con datos representativos. Las coordenadas privadas permanecen bajo control del usuario.               |
| 12 · Exportación y recuperación | Exportaciones, manifiestos y copias coordinadas.                                                               | Restauración independiente conserva hashes, metadatos, catálogo y álbumes.                                                                |
| 13 · Seguridad de producción    | Recuperación de cuentas, sesiones, registro controlado, cuotas, auditoría y evaluación de MFA.                 | Acceso remoto preparado con controles y revocación verificados.                                                                           |
| 14 · Despliegue doméstico       | Compose, disco dedicado, TLS, observabilidad y respaldos. Evaluación de Coolify, Cloudflare Tunnel y VPN.      | Entorno aprobado con capacidad y restauración probadas, rutas privadas y límites de transferencia conocidos.                              |
| 15 · Android                    | Selección, subida, reanudación y respaldo opcional.                                                            | Permisos mínimos y sincronización comprobada en dispositivos reales ante desconexiones y restricciones de segundo plano.                  |
| 16 · Funciones inteligentes     | Similitud, ráfagas y funciones opcionales de análisis local.                                                   | Funciones validadas según coste y privacidad. Las biométricas requieren habilitación explícita del usuario.                               |

### Auditoría de cobertura

Evaluación del código, documentación y pruebas del bloque A. **Verificado** significa implementado y comprobado con evidencia documental o una prueba indicada. **Parcial** indica que existe un flujo con alcance incompleto. **Sin verificar** indica una implementación sin comprobación del escenario concreto. **Pendiente** indica que falta implementar. **Bloqueado** requiere una decisión, recurso o validación externa. Una compilación de Android acredita el empaquetado.

#### Fase 0 · Diseño

- **Verificado** · Inventario de una parte de Takeout, visión, almacenamiento privado híbrido, contrato, deduplicación, propiedad, plan de recuperación, roadmap y ADR. Las guías y dependencias se revisaron en el repositorio. [Evidencia](metadata.md#evidencia-de-fase-0) · [Diseño](architecture.md#diseño-de-la-biblioteca-multimedia).
- **Parcial** · La investigación inicial cubre una parte de la exportación y un original suelto.
- **Sin verificar** · Representatividad del resto de la biblioteca y etiquetas propietarias.

#### Fase 1 · Almacenamiento

- **Verificado** · Raíz dedicada y montaje privado, claves validadas, JPEG/PNG/MP4 por flujo, SHA-256 y tamaños. Publicación exclusiva, concurrencia, integridad, originales con datos distintos, rechazo de rutas y enlaces, volumen ausente o incorrecto, truncamiento, interrupción y limpieza de temporales propios. `storage.test.ts`.
- **Sin verificar** · ENOSPC real, falta de permisos en el disco definitivo y corte abrupto del sistema durante escritura.
- **Verificado** · Inspección de solo lectura y detección de alteración SHA-256 y JSON pendientes en PostgreSQL aislado. [Inspección](storage.md#uso-y-mantenimiento).

#### Fase 2 · Metadatos

- **Verificado** · Contrato Zod versionado para JPEG/PNG/MP4, EXIF/IPTC/XMP, dimensiones, orientación, vídeo/audio y GPS. Fechas sin zona, ceros válidos, etiquetas privadas, conflictos, JSON normalizado, fallos y plazo de extracción. `metadata.test.ts` y `metadata.integration.test.ts`.
- **Sin verificar** · Variantes propietarias y orientación inválida en una muestra física adicional.
- **Pendiente** · WebP, HEIC/HEIF, GIF, AVIF, TIFF, RAW, MOV, WebM, MKV, Motion Photos y Live Photos.

#### Fase 3 · Catálogo

- **Verificado** · Migraciones e integración PostgreSQL, originales y fuentes por propietario, deduplicación concurrente, metadatos normalizados, detalle, paginación, acceso privado, HTTP Range válido e inválido y reconciliación de JSON tras un fallo de escritura. `media.integration.test.ts`.
- **Parcial** · La inspección compara archivos ausentes, referencias, derivados y JSON. Se verificaron corrupción y recuperación de JSON pendientes. Queda por simular un corte real en cada punto entre publicación y confirmación de PostgreSQL.

#### Fase 4 · Takeout

- **Verificado** · Inventario y simulación, carpetas y ZIP, múltiples partes, rutas Unicode/U+00A0, variantes de sidecar, comprobación de título, ambigüedad, huérfanos y JSON inválidos. Límites, rutas ZIP, CRC, preservación de JSON y rutas, deduplicación y reintento por lote con fuentes intactas. En web se comprobó la selección y la asociación desde multipart. `takeout-inventory.test.ts` y `media.integration.test.ts`.
- **Verificado** · Historial por cuenta, entradas persistentes, detección de trabajo sin propietario activo, cancelación de un lote interrumpido y reintento de fuentes completas tras recrear la API. `media.integration.test.ts`.
- **Parcial** · La interfaz actual muestra el último lote. La API ofrece historial, errores por archivo, reintento y cancelación. Los controles correspondientes quedan para el bloque visual.
- **Sin verificar** · Interrupción del proceso durante recepción, cancelación activa de un archivo grande, ZIP64 de gran tamaño y procesamiento de una exportación real completa. [Límites](imports.md#reanudación-y-seguridad).

#### Fase 5 · Archivos sueltos

- **Verificado** · Carga autenticada por archivo, múltiples selecciones web, lote de carpeta por CLI, flujo con tamaño y MIME real, normalización, deduplicación, idempotencia, progreso por archivo y errores individuales. Rechazo de incompletos y cancelación de escritura en el motor. `media.integration.test.ts`, `storage.test.ts` y `AppRoutes.test.tsx`.
- **Sin verificar** · Cancelación durante una carga larga desde un navegador real.
- **Pendiente** · Continuar un archivo interrumpido desde un desplazamiento.

#### Fase 6 · Procesamiento

- **Verificado** · Trabajos persistentes, miniaturas y vistas previas JPEG, proporciones y orientación de foto, recuperación de una concesión vencida y publicación con original intacto. `media.integration.test.ts`.
- **Verificado** · Un worker con concesión vencida o token desplazado no ejecuta la publicación. Se regeneraron dos pares de derivados tras restaurar la copia.
- **Sin verificar** · Apagado real durante FFmpeg, rotación del derivado de vídeo, regeneración masiva y consumo bajo carga. [Worker](processing.md).
- **Pendiente** · Transcodificación de vídeos para códecs incompatibles.

#### Fase 7 · Interfaz base

- **Verificado** · Botón, panel, entrada con etiqueta, avisos, encabezado, navegación de rutas, estados de sesión y formularios principales en pruebas DOM. `AppRoutes.test.tsx`.
- **Sin verificar** · Paleta y tokens CSS, tipografía, claro/oscuro del sistema, responsive, foco, accesibilidad visual y controles nativos en navegadores y dispositivos reales. Tarjetas, rejilla, buscador, visor y panel de información existen como componentes de biblioteca.
- **Pendiente** · Piezas compartidas de botón de icono, diálogo, menú, drawer, tooltip, spinner, skeleton y toast si la propuesta visual demuestra su necesidad.

#### Fase 8 · Galería y visor

- **Verificado** · Cronología, meses, fecha desconocida, cursor, navegación anterior/siguiente y teclado en pruebas DOM. Miniatura, detalle autorizado y entrega web de originales por rangos.
- **Parcial** · El visor presenta cámara, fecha, dimensiones, tamaño, duración, procedencia y ubicación autorizada. Incluye zoom, pantalla completa y carga diferida.
- **Sin verificar** · Reproducción y descarga completas en navegador real, perfil de memoria y uso móvil.
- **Pendiente** · Navegación dedicada por año, gestos y reproducción/descarga originales en Android.

#### Fase 9 · Administración

- **Verificado** · Selección, importación web, edición de metadatos, favoritos, archivo, papelera, restauración y borrado del catálogo con confirmación y aislamiento. Se conservan los bytes originales. `media.integration.test.ts` y `AppRoutes.test.tsx`.
- **Parcial** · Historial limitado, progreso de carga web, proyección de conflictos y contadores de espacio. **Sin verificar** · Descargas múltiples en navegador y reintento manual desde el visor.
- **Pendiente** · Informe recuperable por archivo y simulación de recuperación de espacio.

#### Fase 10 · Álbumes

- **Verificado** · Creación, membresía múltiple, portada, aislamiento, conservación del original al retirar álbum, lista de membresías y selector de candidatos. Alta desde álbum y visor probada en DOM.
- **Fase 02** · Carpetas virtuales, búsqueda por nombre y descripción, lista ordenable y navegación paginada. La ficha de fase registra el aislamiento, las mediciones y las evidencias del navegador.
- **Pendiente** · Agrupación automática por dispositivo y orden manual de álbumes.

#### Fase 11 · Búsqueda y lugares

- **Verificado** · Texto, favoritos, tipo, fecha, presencia de GPS, filtros combinados y aislamiento de ubicación por propietario. El filtrado por álbum también está cubierto. `media.integration.test.ts`.
- **Sin verificar** · Cada variante de cámara y dispositivo, todos los cruces entre filtros y vistas, planes de consulta con volumen representativo y usabilidad de la ubicación. `media/search.ts`.
- **Pendiente** · Visualización geográfica, búsqueda por región o mapa.
- **Propuesta pendiente de aprobación** · Mapa unificado con MapLibre y OpenFreeMap, Natural Earth como respaldo y un selector de ubicación reutilizable con búsqueda de Photon para Lugares, edición y Organizar. Separa la búsqueda manual de la resolución automática. [ADR 025](adr/025-cartografia-y-geocodificacion.md#propuesta--mapa-unificado-pendiente-de-aprobación)

#### Fase 12 · Exportación y recuperación

- **Verificado** · Copia coordinada y recuperación aislada de PostgreSQL y del volumen con dos originales sintéticos, hashes, JSON, álbum, membresías, regeneración y descarga autenticada con Range. [Ensayo](backup.md#ensayo-reproducible-con-datos-sintéticos).
- **Sin verificar** · Recuperación desde un medio externo cifrado con una biblioteca de tamaño real.
- **Pendiente** · Reconstrucción del catálogo solo desde manifiestos de exportación.

#### Fase 13 · Seguridad

- **Verificado** · Sesiones, revocación, registro controlado, Argon2id y recuperación familiar/por operador, roles, CSRF, CORS, cuotas concurrentes, auditoría de cuentas y límites de importación. `auth.integration.test.ts`, `http.test.ts` y `media.integration.test.ts`.
- **Parcial** · HTTPS y secretos configurables. La auditoría cubre acciones de cuentas.
- **Sin verificar** · Revisión integral de producción y ciclo real de certificados.
- **Bloqueado** · Proveedor y reglas de correo, invitaciones y estrategia MFA.

#### Fase 14 · Despliegue doméstico

- **Verificado** · Compose local y configuración de producción validada, PostgreSQL interno, usuario de aplicación sin privilegios, persistencia, salud/disponibilidad y límites declarados. Guías de TLS, rotación de logs, capacidad, estado de lotes y respaldo. [Despliegue](deployment.md).
- **Parcial** · Evaluación documental de VPN, Cloudflare Tunnel y Coolify. **Sin verificar** · Monitorización y apagado en el servidor definitivo, permisos y recuperación del disco dedicado, límites reales de transferencia.
- **Bloqueado** · Servidor, dominio, certificados, VPN e integración real con Coolify sujetos a decisión y autorización.

#### Fase 15 · Android

- **Verificado** · APK de depuración y AAB compilados previamente. Las pruebas del cliente y API ejercitan Bearer, renovación, revocación y almacenamiento seguro simulado.
- **Parcial** · Selección múltiple, progreso, cola privada con reintento por archivo y detección de conectividad en primer plano. **Sin verificar** · Selector, Keystore, memoria, subida y reintento en un dispositivo real.
- **Pendiente** · Reanudación por bytes, respaldo automático, selección persistente de carpetas, restricciones de Wi‑Fi/carga y notificaciones. **Bloqueado** · Ensayo con dispositivo autorizado y API HTTPS accesible.

#### Fase 16 · Funciones inteligentes

- **Verificado** · Huella visual local, coincidencias y sugerencia de ráfaga por proximidad sin mezclar propietarios. `media.integration.test.ts`.
- **Parcial** · Agrupación heurística de posibles ráfagas.
- **Sin verificar** · Precisión, falsos positivos y coste con una biblioteca grande.
- **Pendiente** · OCR, objetos, animales, búsqueda semántica, recuerdos, eventos y sugerencias. **Bloqueado** · Rostros y agrupación de personas requieren decisión y consentimiento explícito.

## Antes de abrir el registro al público

| Pendiente                    | Dependencias                                                                 | Criterio de aceptación                                                                                     |
| ---------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Verificación de correo       | Requisitos de entrega, proveedor evaluado, dominio remitente y UX de reenvío | Token de un uso con vencimiento y reenvío limitado. El servidor aplica la política a cuentas sin verificar |
| Recuperación de contraseña   | Requisitos de correo, análisis de abuso y política de revocación             | Respuesta uniforme, token de un uso con vencimiento y revocación de sesiones tras el cambio                |
| Integración de correo        | Volumen, privacidad, residencia de datos y requisitos de entrega definidos   | Envío y fallos probados, secretos separados por ambiente y trazas sin datos sensibles                      |
| Dominio y certificados HTTPS | Host, DNS, certificados y proxy TLS                                          | HTTPS válido, IP cliente revisada y registro, renovación y cierre verificados en web y Android             |

## Etapas posteriores

| Pendiente                                | Dependencias                                          | Criterio de aceptación                                                    |
| ---------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------- |
| Publicación en Google Play y soporte iOS | Firma, requisitos de tienda y pruebas en dispositivos | Artefactos firmados y flujos completos validados en cada plataforma       |
| Pruebas end-to-end                       | Entorno HTTPS de prueba y datos aislados              | Registro, login, renovación y cierre recorridos desde navegador y Android |

GitHub Actions y la depuración manual de sesiones ya están disponibles. La programación diaria de la depuración se configura al desplegar.

## Estabilización de Photos Web

- **Verificado** · Los resultados de la consolidación técnica, medidas y restauración están en el [informe del bloque A](stability.md).
- **Verificado** · Auditoría visual inicial en Edge con tres tamaños, dos temas y reproducción de un vídeo sintético. [Capturas y propuesta](design.md).
- **Bloqueado** · Rediseño general a la espera de aprobación de la propuesta. La validación de accesibilidad y la prueba multimedia amplia siguen pendientes.
- **Pendiente** · Formatos adicionales, funciones inteligentes y migración al servidor definitivo. Android conserva sus hitos separados.

## Biblioteca familiar compartida

- **Pendiente** · Separar la identidad de cuenta, la biblioteca, la procedencia y el permiso efectivo. Definir los derechos de escritura y las reglas de cuentas familiares antes de diseñar la migración.
- **Pendiente** · Evolucionar catálogo y claves físicas a la identidad de biblioteca. Revisar el alcance de la deduplicación, las cuotas y las apariciones de origen. Preservar el aislamiento al migrar bibliotecas existentes.
- **Pendiente** · Aplicar en el backend la autorización de álbumes, originales, miniaturas, metadatos, búsquedas, exportaciones y descargas. Incorporar concesión y revocación a la administración de cuentas con pruebas entre usuarios.
