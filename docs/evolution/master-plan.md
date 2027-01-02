# Photos — Plan maestro de evolución funcional y navegación cronológica avanzada

## 1. Contexto del proyecto

Photos es una plataforma privada para almacenar, organizar, consultar y conservar fotografías y vídeos familiares.

El objetivo es construir una aplicación intuitiva, eficiente, segura y mantenible, capaz de gestionar grandes bibliotecas multimedia y facilitar su organización continua a medida que se incorporan nuevas fotografías y vídeos.

El diseño visual actual está aprobado por el usuario.

La arquitectura tecnológica actual está aprobada.

La infraestructura del servidor privado funciona correctamente y queda fuera del alcance de este desarrollo.

Comenzamos una nueva etapa de evolución funcional organizada mediante fases independientes.

## 2. Instrucciones iniciales obligatorias

Antes de realizar cualquier modificación:

- Lee AGENTS.md.
- Lee las skills existentes y aplica las correspondientes.
- Inspecciona la estructura actual del repositorio.
- Revisa la documentación técnica.
- Revisa el roadmap existente.
- Revisa los ADR.
- Revisa el sistema de diseño.
- Revisa CHANGELOG.md y la política de versionado, si existen.
- Comprueba las ramas main y develop.
- Comprueba el estado de Git.
- Identifica la última versión publicada.
- Comprueba las pruebas y el estado de CI.
- Identifica funcionalidades ya implementadas que puedan reutilizarse.

No asumas que una funcionalidad está pendiente sin comprobar el código existente.

No repitas implementaciones que ya funcionan.

Conserva cualquier cambio local existente.

Trabaja en develop.

## 3. Filosofía de desarrollo

Aplica los siguientes principios:

- Clean Code.
- KISS.
- DRY.
- YAGNI.
- Separación de responsabilidades.
- Composición de componentes.
- Tipado estricto.
- Reutilización razonable.
- Seguridad desde el diseño.
- Privacidad desde el diseño.
- Rendimiento medido.
- Accesibilidad.
- Mantenibilidad a largo plazo.

Evita:

- Sobreingeniería.
- Abstracciones prematuras.
- Componentes gigantes.
- Duplicación de lógica.
- Dependencias innecesarias.
- Refactorizaciones sin relación con la fase activa.
- Funcionalidades ficticias.
- Datos simulados en producción.
- Soluciones temporales que se conviertan en deuda técnica permanente.

Utiliza nombres claros y código en inglés, respetando las convenciones existentes.

Mantén la interfaz y la documentación del proyecto en español.

## 4. Arquitectura tecnológica

Conserva la arquitectura existente:

- Monorepositorio npm workspaces.
- Node.js.
- TypeScript estricto.
- React.
- Vite.
- React Router.
- CSS nativo.
- CSS Modules.
- Fetch.
- Express.
- TypeORM.
- PostgreSQL.
- Docker.
- Docker Compose.
- Nginx.
- Contratos compartidos.
- Validación mediante los mecanismos existentes.
- Vitest.
- Biome.
- GitHub Actions.

Conserva también:

- Almacenamiento de originales inmutables.
- Deduplicación mediante SHA-256.
- Metadatos normalizados.
- Metadatos portables.
- Procesamiento multimedia persistente.
- Acceso autenticado a los archivos.
- Paginación por cursor.
- Aislamiento actual entre usuarios.
- Separación entre desarrollo y producción.

No introduzcas Redux, TanStack Query, Tailwind, Axios, Redis, Elasticsearch, MinIO, Kubernetes ni otros servicios o frameworks sin una necesidad demostrada y autorización previa.

No modifiques la infraestructura del servidor privado.

## 5. Plan maestro aprobado

El desarrollo seguirá las siguientes fases.

#### Base del proyecto

- [x] **v0.1.0 — Base funcional y diseño aprobado.**

#### Etapa 1 · Evolución web

- [x] **Fase 00 — v0.1.1 — Consolidación técnica.**
- [x] **Fase 01 — v0.2.0 — Navegación cronológica avanzada.**
- [x] **Fase 02 — v0.3.0 — Carpetas virtuales y álbumes.**
- [ ] **Fase 03 — v0.4.0 — Etiquetas y metadatos.**
- [ ] **Fase 04 — v0.5.0 — Centro de organización.**
- [ ] **Fase 05 — v0.6.0 — Importaciones inteligentes.**
- [ ] **Fase 06 — v0.7.0 — Duplicados y agrupaciones.**
- [ ] **Fase 07 — v0.8.0 — Búsqueda y exploración.**
- [ ] **Fase 08 — v0.9.0 — Lugares y mapas.**
- [ ] **Fase 09 — v0.10.0 — Almacenamiento y conservación.**
- [ ] **Fase 10 — Validación web integral.**
- [ ] **Fase 11 — Biblioteca familiar compartida.**
- [ ] **Photos v1.0.0 — Primera versión estable, cierre de las fases 00–11.**

#### Etapa 2 · Evolución posterior a la versión web estable

- [ ] **Fase 12 — Gestión documental.**
- [ ] **Fase 13 — Home. Desarrollo pendiente de validación.**
- [ ] **Posteriores — Android e inteligencia multimedia local.**

Cada casilla se marca tras la aprobación del desarrollo por el usuario. El [seguimiento](progress.md) registra el estado y enlaza las evidencias.

### Fase 00 — Consolidación técnica

Objetivo: verificar que la base actual es suficientemente sólida para continuar.

Alcance:

- Estabilidad.
- Seguridad.
- Recuperación de importaciones.
- Concurrencia.
- Almacenamiento.
- Procesamiento multimedia.
- Respaldos y restauración.
- Pulido de pantallas secundarias.
- Validación del diseño aprobado.
- Identificación de deuda técnica relevante.

No repetir trabajos ya completados.

### Fase 01 — Navegación cronológica avanzada

Objetivo: encontrar fotografías y vídeos de cualquier periodo de manera inmediata.

Alcance:

- Barra cronológica lateral derecha.
- Navegación por años y meses.
- Salto directo a periodos antiguos.
- Sincronización con el desplazamiento.
- Navegación rápida mediante arrastre.
- Vistas de años, meses y fotografías.
- Densidad ajustable.
- Conservación del contexto.
- Experiencia móvil.
- Fotografías sin fecha conocida.

### Fase 02 — Carpetas virtuales y álbumes

Objetivo: organizar grandes bibliotecas mediante estructuras jerárquicas intuitivas.

Alcance:

- Carpetas virtuales.
- Subcarpetas.
- Organización jerárquica de álbumes.
- Mover álbumes entre carpetas.
- Renombrar carpetas.
- Navegación mediante breadcrumbs.
- Búsqueda y ordenación.
- Portadas personalizables.
- Operaciones seguras.

Una fotografía podrá pertenecer a varios álbumes sin duplicar físicamente el archivo.

Las carpetas serán estructuras lógicas del catálogo, independientes del almacenamiento físico.

### Fase 03 — Etiquetas y metadatos

Objetivo: mejorar la clasificación y corregir información de las fotografías.

Alcance:

- Etiquetas reutilizables.
- Edición individual.
- Edición masiva.
- Títulos.
- Descripciones.
- Corrección de fechas.
- Corrección de ubicaciones.
- Fechas aproximadas.
- Conservación de valores originales.
- Procedencia de metadatos.
- Indicadores de información incompleta y mecanismos reutilizables para Organizar.

No modificar los archivos originales.

No inventar fechas exactas cuando únicamente se conozca el año o el mes.

### Fase 04 — Centro de organización

Objetivo: facilitar el mantenimiento continuo de la biblioteca.

Crear un asistente de revisión progresiva llamado Organizar. Debe priorizar contenido que necesita atención, guardar el progreso y reutilizar la galería y los selectores de etiquetas y álbumes. Presentar su propuesta funcional y visual antes de implementarlo.

El asistente ayuda a identificar:

- Fotografías sin álbum.
- Contenido sin revisar.
- Contenido sin revisar.
- Fotografías sin fecha.
- Fotografías sin ubicación.
- Metadatos incompletos.
- Capturas de pantalla.
- Archivos grandes.
- Duplicados y similares cuando sus funcionalidades estén disponibles.

Incorporar:

- Selección por rangos.
- Selección por días y meses.
- Selección de resultados.
- Operaciones masivas.
- Clasificación.
- Indicadores reales de organización.

No convertir cada herramienta en una sección independiente del menú principal.

Organizar será el punto de entrada para revisar conjuntos que incorporen las siguientes fases. Cada fuente reutilizará sus filtros, el visor y la selección.

- **05 · Importaciones inteligentes**. Revisar una importación o archivos recién incorporados y agrupar por carpeta, dispositivo y procedencia original.
- **06 · Duplicados y agrupaciones**. Revisar duplicados exactos, similares, ráfagas y versiones editadas. Comparar archivos, elegir un representante y actuar sobre el grupo.
- **07 · Búsqueda y exploración**. Abrir filtros combinados, álbumes inteligentes y procedencias en Organizar. Incluir capturas de pantalla y otros tipos cuando los datos permitan identificarlos de forma fiable.
- **09 · Almacenamiento y conservación**. Revisar archivos grandes y problemas de integridad en originales o derivados. Conservar el estado de revisión al exportar en formato portable.
- **Etapa posterior · Inteligencia multimedia local**. Incorporar sugerencias sobre calidad, desenfoque, contenido, personas, documentos, eventos y recuerdos a la misma revisión.

### Fase 05 — Importaciones inteligentes

Objetivo: facilitar la incorporación continua de fotografías y vídeos.

Alcance:

- Bandeja de entrada.
- Añadidos recientemente.
- Historial de importaciones.
- Procedencia.
- Previsualización.
- Clasificación posterior a la importación.
- Conservación opcional de estructuras de carpetas.
- Creación opcional de álbumes.
- Recuperación y reintentos.
- Detección de duplicados.
- Informes de importación.

Permitir elegir, según corresponda:

- Importar únicamente a la galería.
- Importar a un álbum.
- Crear álbumes por subcarpetas.
- Conservar una estructura virtual de carpetas.

No asumir que todas las carpetas de Google Takeout representan álbumes.

Distinguir siempre la fecha de captura de la fecha de incorporación.

El diseño y las decisiones de importaciones y del [centro de ayuda](phase-05-smart-imports.md#centro-de-ayuda-dentro-de-photos) se revisan juntos en la fase 05. Los artículos, ejemplos, atajos, preguntas frecuentes y capturas usan la [guía de usuario](../user-guide/README.md) como fuente única y se actualizan con cada cambio funcional.

### Fase 06 — Duplicados y agrupaciones

Objetivo: reducir el desorden visual sin perder recuerdos.

Alcance:

- Consolidación de la deduplicación exacta.
- Fotografías visualmente similares.
- Comparación lado a lado.
- Agrupación de ráfagas.
- Agrupación de versiones.
- Selección de fotografía representativa.
- Revisión manual.
- Comparación de resolución, tamaño y metadatos.

Reutilizar los mecanismos de similitud existentes.

Nunca eliminar automáticamente fotografías similares.

### Fase 07 — Búsqueda y exploración

Objetivo: encontrar contenido mediante múltiples criterios.

Alcance:

- Búsqueda por nombre.
- Descripción.
- Etiquetas.
- Fechas.
- Tipo multimedia.
- Álbumes.
- Cámaras.
- Dispositivos.
- Procedencia.
- Resolución.
- Duración.
- Estado de organización.
- Filtros combinados.
- Categorías multimedia.
- Álbumes inteligentes.

Los álbumes inteligentes deberán representar reglas de búsqueda persistentes y actualizarse dinámicamente.

Aprovechar PostgreSQL antes de considerar infraestructura adicional.

### Fase 08 — Lugares y mapas

Objetivo: explorar recuerdos mediante su ubicación geográfica.

Alcance:

- Fotografías con coordenadas.
- Agrupación geográfica.
- Mapa interactivo.
- Búsqueda por lugares.
- Corrección de ubicaciones.
- Privacidad de coordenadas.
- Evaluación de cartografía y resolución de nombres.

No enviar coordenadas privadas a servicios externos sin evaluar previamente sus implicaciones y obtener autorización.

### Fase 09 — Almacenamiento y conservación

Objetivo: administrar y conservar bibliotecas de gran tamaño.

Alcance:

- Distribución del almacenamiento.
- Originales.
- Fotografías.
- Vídeos.
- Derivados.
- Papelera.
- Archivos grandes.
- Integridad mediante hashes.
- Inventario de archivos huérfanos.
- Exportación portable.
- Respaldos.
- Restauración verificada.

No introducir eliminación física automática de originales.

Los respaldos deben ser independientes del almacenamiento principal.

### Fase 10 — Validación integral y versión estable web

Objetivo: preparar Photos para el uso familiar real.

Alcance:

- Pruebas funcionales.
- Seguridad.
- Rendimiento.
- Concurrencia.
- Grandes bibliotecas.
- Importaciones representativas.
- Reproducción multimedia.
- Accesibilidad.
- Recuperación ante fallos.
- Restauración completa.
- Validación de experiencia de usuario.
- [Validación integral de la ayuda ya implementada](phase-10-web-validation.md#validación-integral-de-la-ayuda).

Evaluar catálogos sintéticos de:

- 1.000 elementos.
- 10.000 elementos.
- 50.000 elementos.
- 100.000 elementos.

Utilizar una cantidad representativa de archivos físicos sin generar cientos de gigabytes innecesarios.

### Fase 11 — Biblioteca familiar compartida

Objetivo: operar un único catálogo familiar con cuentas individuales, autorización por carpeta principal, aportaciones revisadas y solicitudes de eliminación. El administrador comienza en Mi perfil y activa el modo Administrador para gestionar toda la biblioteca.

La [ficha de fase](phase-11-family-library.md) conserva los antecedentes. Las decisiones aprobadas de la fase 11.1 se detallan en el [modelo definitivo](phase-11-final-model.md). La [consolidación de las fases web](consolidation-00-11.md) y el [cierre técnico de v1.0.0](release-1.0.0.md) reúnen la evidencia para la última revisión independiente.

### Fase 12 — Gestión documental

Organizar y conservar documentos mediante Documents, con sesión y almacenamiento compartidos con Photos. La [ficha de fase](phase-12-documents.md) recoge las decisiones aplicadas, los límites y la validación.

### Fase 13 — Home

Organizar el hogar mediante planificación de menús, compras, movimientos, facturas, presupuestos, metas y calendario. Authentication gestiona el acceso explícito a la aplicación. La ficha de fase registra el desarrollo y la validación pendiente. [Fase 13](phase-13-home.md)

### Posterior — Android

Objetivo: incorporar automáticamente nuevos recuerdos desde dispositivos móviles.

Alcance:

- Subida automática.
- Sincronización.
- Colas persistentes.
- Selección de carpetas.
- Reintentos.
- Restricciones de red.
- Respaldo multimedia.
- Reproducción y descarga.
- Pruebas en dispositivos reales.

En desarrollo como una única app Capacitor con los cuatro frontends y plugins Java propios, una app por despliegue con identidad permanente, compilación y firma en un equipo local emparejado y distribución desde el servidor de Photos, que verifica cada APK. La [ficha de fase](phase-12-android.md) recoge las decisiones, los bloques, los criterios de aceptación y las evidencias pendientes. [ADR 036](../adr/036-android-app-unificada.md) · [ADR 037](../adr/037-android-por-despliegue.md)

### Posterior — Inteligencia multimedia local

Objetivo: facilitar la organización mediante procesamiento inteligente.

Evaluar posteriormente:

- Reconocimiento facial.
- Agrupación por personas.
- Reconocimiento de texto.
- Búsqueda semántica.
- Reconocimiento de objetos.
- Detección de documentos.
- Detección de fotografías borrosas.
- Recuerdos automáticos.
- Sugerencias de organización.
- Agrupación por eventos.

Priorizar procesamiento local, privacidad y consumo razonable de recursos.

No introducir servicios de inteligencia artificial durante las fases iniciales.

## 6. Documentación permanente del plan

Todo el proceso debe quedar documentado mediante archivos Markdown dentro del repositorio.

No depender de conversaciones externas para retomar el desarrollo.

Inspecciona la estructura documental existente y crea o adapta la siguiente organización:

```text
docs/
├── roadmap.md
├── design-system.md
├── versioning.md
├── adr/
└── evolution/
    ├── README.md
    ├── master-plan.md
    ├── progress.md
    ├── phase-00-consolidation.md
    ├── phase-01-timeline.md
    ├── phase-02-folders-albums.md
    ├── phase-03-tags-metadata.md
    ├── phase-04-organization.md
    ├── phase-05-smart-imports.md
    ├── phase-06-duplicates.md
    ├── phase-07-search-explore.md
    ├── phase-08-places.md
    ├── phase-09-storage.md
    ├── phase-10-web-validation.md
    ├── phase-11-family-library.md
    ├── phase-12-android.md
    └── phase-13-local-intelligence.md
```

Mantén también CHANGELOG.md en la raíz.

Adapta los nombres a las convenciones existentes cuando esté justificado.

No dupliques documentos de versionado ni documentación existente.

No elimines el historial del roadmap anterior.

Utiliza enlaces relativos.

### 6.1 master-plan.md

Debe contener la visión del producto, los principios y el alcance completo de las catorce fases aprobadas.

Las fases futuras deben registrar los requisitos de producto, sin establecer prematuramente decisiones técnicas definitivas.

### 6.2 README.md

Debe contener:

- Propósito de la documentación.
- Índice de fases.
- Enlaces.
- Metodología.
- Procedimiento para retomar el desarrollo.
- Reglas de aprobación.
- Reglas de cierre.

### 6.3 progress.md

El [seguimiento](progress.md) registra la fase actual, su versión objetivo, el trabajo completado y pendiente, las pruebas y los bloqueos que afecten la siguiente tarea.

### 6.4 Documentación individual

Cada fase deberá registrar progresivamente:

1. Objetivo.
2. Contexto.
3. Alcance.
4. Fuera de alcance.
5. Requisitos funcionales.
6. Requisitos visuales.
7. Diseño técnico.
8. Seguridad.
9. Migraciones.
10. Plan de implementación.
11. Criterios de aceptación.
12. Pruebas.
13. Evidencias.
14. Decisiones.
15. Problemas pendientes.
16. Resultado.
17. Aprobación.
18. Versión asociada.

### 6.5 AGENTS.md

Añade instrucciones breves para que futuras sesiones:

- Consulten docs/evolution/README.md.
- Consulten master-plan.md.
- Consulten progress.md.
- Identifiquen la fase activa.
- Lean su especificación.
- Respeten las aprobaciones.
- Actualicen la documentación.
- No comiencen fases posteriores automáticamente.

No conviertas AGENTS.md en una copia completa del plan maestro.

## 7. Metodología obligatoria por fase

Usa la [lista de comprobación por fase](README.md#lista-de-comprobación-por-fase) desde el diseño hasta la aprobación del usuario. Registra las evidencias en la ficha individual.

## 8. Política de versionado

Las versiones objetivo sirven para planificar. El usuario administra [el versionado y la publicación](../versioning.md). La primera versión web estable, v1.0.0, cierra las fases 00–11. La revisión independiente y la autorización del propietario preceden a la publicación y al comienzo de la fase 12.

## 9. Diseño visual

El diseño actual está aprobado.

No realizar otro rediseño general.

Conservar:

- Identidad visual.
- Logotipo.
- Colores.
- Tipografía.
- Espaciados.
- Iconografía.
- Temas claro y oscuro.
- Cabecera.
- Navegación lateral.
- Navegación móvil.
- Galería de filas justificadas.
- Visor multimedia.
- Componentes reutilizables.
- Patrones de interacción.

Las fotografías deben continuar siendo las protagonistas.

No convertir Photos en un dashboard administrativo genérico.

Las nuevas funcionalidades deben integrarse de forma natural en el sistema de diseño existente.

La evolución futura de la navegación podrá incluir:

- Fotografías.
- Álbumes.
- Explorar.
- Favoritos.
- Añadidos recientemente.
- Lugares.
- Archivo.
- Papelera.
- Organizar.
- Importaciones.
- Almacenamiento.
- Configuración.

No incorporar todavía secciones correspondientes a funcionalidades no implementadas.

No crear enlaces ficticios.

## 10. Primera tarea: comprobar la fase 00

Antes de implementar la navegación cronológica, inspecciona el estado real de la consolidación técnica.

Verifica:

- Estado del repositorio.
- Resultado de CI.
- Diseño aprobado.
- Pantallas secundarias.
- Seguridad.
- Autorización.
- Consistencia entre PostgreSQL y almacenamiento.
- Integridad de originales.
- Recuperación de importaciones.
- Persistencia de trabajos.
- Concurrencia de procesamiento.
- Respaldos.
- Restauración.
- Pruebas relevantes.

Identifica qué está:

- Implementado y verificado.
- Implementado pero no verificado.
- Parcialmente implementado.
- Pendiente.
- Bloqueado.

No repitas implementaciones existentes.

No declares estabilidad sin evidencias.

No realices pruebas destructivas sobre bibliotecas personales.

Registra los resultados en phase-00-consolidation.md.

Clasifica los problemas según su impacto real.

Resuelve únicamente los trabajos necesarios para consolidar la base actual dentro del alcance autorizado.

Si existen decisiones importantes, operaciones destructivas o cambios arquitectónicos necesarios, solicita autorización.

Presenta el resultado de la fase 00 y espera aprobación antes de comenzar la fase 01.

La siguiente especificación debe quedar documentada desde ahora, pero su implementación comenzará únicamente después del cierre aprobado de la fase 00.

[Especificación completa de la fase 01](phase-01-timeline.md).

## 33. Seguridad y conservación transversal

Todas las fases deben preservar:

- Integridad de originales.
- Metadatos originales.
- Procedencia.
- Autorización.
- Privacidad.
- Consistencia entre catálogo y almacenamiento.
- Recuperación ante interrupciones.
- Idempotencia.
- Capacidad de respaldo.
- Capacidad de restauración.

No realizar pruebas destructivas sobre bibliotecas personales.

No importar masivamente fotografías personales sin autorización.

No eliminar archivos originales automáticamente.

No modificar la infraestructura del servidor.

No desplegar en producción.

## 34. Seguimiento documental

Al finalizar cada bloque de trabajo:

- Actualizar la especificación de la fase activa.
- Actualizar progress.md.
- Actualizar roadmap.md cuando corresponda.
- Actualizar CHANGELOG.md en Unreleased.
- Actualizar design-system.md cuando existan nuevos patrones visuales.
- Registrar decisiones arquitectónicas mediante ADR cuando esté justificado.
- Actualizar las skills existentes cuando haya patrones nuevos y consolidados.

No crear documentación redundante.

Mantener trazabilidad entre requisitos, implementación, pruebas y resultados.

## 35. Informe de cierre

Presentar en español:

1. Resumen ejecutivo.
2. Funcionalidades completadas.
3. Archivos modificados.
4. Cambios técnicos.
5. Migraciones.
6. Resultados de pruebas.
7. Resultados de rendimiento.
8. Estado de seguridad.
9. Capturas reales.
10. Documentación Markdown actualizada.
11. Problemas pendientes.
12. Limitaciones.
13. Estado de la fase.
14. Recomendación para su aprobación.
15. Recomendación de versionado, únicamente cuando corresponda.

No incrementar la versión automáticamente.

No comenzar la siguiente fase sin autorización.

## 36. Primera acción autorizada

Comienza ahora.

Primero:

1. Inspecciona el repositorio.
2. Registra el plan maestro completo en Markdown.
3. Organiza los documentos de seguimiento.
4. Actualiza AGENTS.md con las instrucciones necesarias.
5. Comprueba la fase 00.
6. Completa los trabajos de consolidación necesarios y autorizados.
7. Presenta las evidencias y el diagnóstico final.
8. Detente y solicita aprobación.

Deja documentada la especificación completa de la fase 01.

No comiences su implementación hasta que el usuario apruebe el cierre de la fase 00.

El objetivo es construir Photos de manera progresiva, con calidad, seguridad, trazabilidad y una excelente experiencia de usuario.
