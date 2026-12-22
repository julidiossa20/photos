# Refactorización del monorepo

La referencia es `6d7e7d7`. Se reorganizaron las entradas y los módulos que concentraban la navegación, el transporte, las operaciones de catálogo y los formularios.

| Archivo                     | Líneas antes | Líneas después | Responsabilidades separadas                                                       |
| --------------------------- | -----------: | -------------: | --------------------------------------------------------------------------------- |
| Home `App.tsx`              |         2212 |              5 | Navegación, sesión, calendario, movimientos, formularios, historial y colecciones |
| Home `RecordForm.tsx`       |         1055 |            449 | Campos, vínculos, ingredientes, vista previa y transformación de datos            |
| Home API `index.ts`         |         1320 |             25 | Lecturas, informes, exportación, facturas, planificación y registros              |
| Cliente HTTP `index.ts`     |         1262 |             29 | Transporte Fetch, errores, sesión y operaciones por dominio                       |
| Documents API `index.ts`    |          873 |             27 | Carpetas, búsqueda, subida, cambios, historial y entrega de archivos              |
| Authentication `App.tsx`    |          672 |              5 | Sesión, acceso, perfil, representación y portal                                   |
| Documents `Library.tsx`     |          738 |            548 | Navegación de carpetas, filtros y ficha de resultados                             |
| Documents `Viewer.tsx`      |          610 |            408 | Previsualización, navegación de páginas y acciones                                |
| Photos `LibraryPage.tsx`    |         1232 |            999 | Revisión de resultados, navegación temporal, acciones del álbum y estados vacíos  |
| Photos `TakeoutImport.tsx`  |         1064 |            876 | Destino de importación e informe de resultados                                    |
| Photos `MediaViewer.tsx`    |          686 |            609 | Controles de revisión y navegación de la cola                                     |
| Photos `FamilyAccounts.tsx` |          755 |            500 | Edición y seguridad de cada cuenta                                                |
| API familiar `routes.ts`    |         1146 |            173 | Administración de cuentas, permisos, aportaciones y solicitudes de retirada       |

Se compararon los 118 métodos públicos del cliente y las declaraciones de las 13 rutas extraídas de Home, 16 de Documents y 23 de familia con la referencia. Los dominios usan una sola instancia de transporte y sesión. Las consultas de informes de Home conservan la transacción de lectura que comparte el panel con las listas. Las operaciones de Documents comparten las comprobaciones de permisos y los servicios de catálogo.

La biblioteca de Photos, el asistente Takeout y su visor siguen concentrando parte de la coordinación de estados y navegación. Home conserva la composición de una ruta con sus filtros, paginación y diálogos. Las rutas históricas de medios, importaciones y restauración mantienen sus flujos transaccionales. Estas piezas quedan pendientes de una descomposición adicional por flujo. La auditoría exhaustiva de extremo a extremo y la verificación de servidores definitivos corresponden a su intervención posterior.

## Validación

- Formato, lint, comprobación de tipos y compilación de los workspaces completados. La suite de Compose con PostgreSQL pasó **176 pruebas en 30 archivos**. Incluye autorización, conservación de originales, recuperación y dos casos nuevos para la precisión de importes y la asociación de errores de ingredientes.
- Chromium recorrió las cuatro aplicaciones en Docker con cuentas y datos sintéticos. Comprobó la sesión y representación, la subida y descarga de originales, carpetas, recetas, calendarios, operaciones financieras y ayuda. También pasó el recorrido específico de privacidad financiera.
- El arranque Vite aislado comprobó las cuatro conexiones HMR desde el mismo origen y un cambio temporal de CSS compartido que se aplicó sin recargar la página. El cambio de prueba se revirtió.
