# Validación de publicación 2.0.0

Validación sobre `develop` desde `9efda05`, con modificaciones locales en ayuda y pruebas. Las escrituras del ensayo usaron cuentas, originales y registros sintéticos. La publicación y el versionado corresponden al propietario.

| Entorno            | Resultado del ensayo                                                                                                                                                                                                                                                                                                         |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desarrollo         | Chromium conectó los cuatro WebSocket de Vite en el origen común. Los cambios reversibles de React y CSS se aplicaron en la pestaña. TypeScript actualizó los dos `dist` y Docker Watch recompiló el backend. Se restauraron las fuentes.                                                                                    |
| Preproducción      | Arranque con el Compose del repositorio, PostgreSQL limpio, migraciones, Nginx y workers. Chromium validó la sesión, la ayuda, la carga y descarga documental y la persistencia tras editar una receta. Al reiniciar PostgreSQL se recuperó la disponibilidad y coincidieron los recuentos de cuentas, documentos y recetas. |
| Producción aislada | Compose de producción, roles separados, migraciones, permisos explícitos, volumen y proxy TLS con certificado de prueba. Pasaron los recorridos de Chromium y las comprobaciones de cookies seguras y originales. Se reiniciaron API y worker. Las imágenes de ejecución prescinden de Vite.                                 |
| Producción real    | Dos comprobaciones de lectura devolvieron HTTP 502 en `/auth/` y `/api/v1/ready`. La API interna respondió 503 y el contenedor web figuraba `Created`. Con su conexión efectiva, PostgreSQL devolvió `42501` para `family_scope` y `libraries`, y `42P01` para `public.application_access`.                                  |

## Evidencia funcional

- **Authentication.** Siete identidades sintéticas. Se verificaron permisos por aplicación y acceso por enlace, representación de dos familiares y atribución de una acción de Home, suspensión, contraseña temporal, cambio de contraseña, cierre de sesión y revocación de un segundo dispositivo.
- **Photos.** La suite de PostgreSQL cubrió los recorridos de v1.0.0 de organización, importación, metadatos, permisos, álbumes, originales, recuperación y paginación. Chromium reprodujo un MP4 y comprobó que un favorito persistía al recargar. La foto sintética se enlazó a una receta.
- **Documents.** Carga múltiple, originales, favoritos, permisos heredados, retirada y recuperación de carpetas. Chromium recorrió un PDF y leyó un CSV. Un PDF de 63 páginas conservó su original y mostró 60 páginas de vista previa. Un TXT superó el límite de indexación y mantuvo todos sus bytes. El renderer procesó PDF escaneado, JPG y DOCX. La revocación de Documents ocultó el enlace asociado desde Home.
- **Home.** Chromium creó y editó una receta, recargó la aplicación y recuperó el cambio. El ensayo HTTPS verificó raciones, regeneración de compras, ingresos, presupuesto, factura vinculada, reversión y pago posterior, retiros que compiten entre sí y calendario entre meses. La suite comprobó pagos simultáneos con un solo gasto activo.
- **Ayuda.** Authentication, Documents y Home usan el tutorial existente con pasos, ejemplos y resultados desde la guía Markdown. Chromium recorrió los tutoriales con teclado. Se añadieron enlaces al visor documental y a las secciones de Home.

La suite completa pasó **171 pruebas en 27 archivos**, con PostgreSQL dedicado e integraciones habilitadas. Pasaron formato, lint, comprobación de tipos y compilación.

El recorrido visual representativo pasó en escritorio, tablet y móvil, en claro y oscuro. Chromium comprobó el mensaje de desconexión de Home y recuperó el acceso tras reconectar. Una muestra de 54 lecturas con tres sesiones solapadas en preproducción dio un p95 de 54 ms en el catálogo sintético.

## Recuperación

El paquete integral se creó con los servicios de escritura del ensayo detenidos. Se verificaron 79 artefactos, se restauró el dump en una base nueva y se abrió una API con volumen separado y `photos_app`. Coincidieron los recuentos de usuarios, medios, documentos, accesos, movimientos, facturas, aportaciones e historial. Se inició sesión con un administrador y un familiar, se comprobó el permiso heredado y se verificó SHA-256 de cinco descargas. Se recuperaron los vínculos de receta y factura. La suite comprobó la restauración portable v1 y v2.

## Decisión pendiente

**No apto para publicar.** La disponibilidad del servidor real queda pendiente de intervención autorizada. También quedan pendientes la matriz completa de lectores de pantalla y dispositivos físicos, carga sostenida con una biblioteca representativa, un ensayo de recuperación física y la repetición exhaustiva en navegador de todos los flujos de importación, cancelación y reintento. Los casos cubiertos por la suite y los recorridos representativos mantienen el alcance descrito arriba.
