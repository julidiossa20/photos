# Roadmap

## Plan de la biblioteca multimedia

Las fases 0 a 11 están verificadas. Las fases 12 a 16 incorporan exportación verificable y [respaldo](backup.md), recuperación por operador, sesiones revocables, cuotas, controles de [despliegue](deployment.md), cola manual de Android y comparación visual local.

El despliegue en el servidor definitivo, el ensayo en un dispositivo real y la copia automática de Android quedan pendientes. Correo, MFA y funciones biométricas requieren decisiones de producto y del entorno. La [arquitectura](architecture.md#diseño-de-la-biblioteca-multimedia) enlaza las decisiones de las fases anteriores.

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

El almacenamiento, los extractores y el catálogo cuentan con pruebas sintéticas. La fase 6 evaluará Sharp y FFmpeg para derivados. Cada incorporación se revisa cuando existe su caso de uso. Las skills actuales cubren los cambios de arquitectura, seguridad y pruebas. Las especializadas en multimedia se evaluarán cuando haya un flujo implementado que documentar.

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
