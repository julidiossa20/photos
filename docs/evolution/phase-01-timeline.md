# Fase 01 · Navegación cronológica avanzada

Especificación de producto y [resultados](#resultados-de-la-fase). El usuario aprobó el paso desde la [fase 00](phase-00-consolidation.md) el 4 de diciembre de 2026.

## 11. Objetivo

Implementar una navegación temporal intuitiva, inspirada en la facilidad de navegación de Google Photos, conservando la identidad visual de Photos.

El usuario debe poder localizar fotografías de cualquier año y mes sin recorrer manualmente toda la biblioteca.

La navegación debe utilizar el catálogo completo autorizado de PostgreSQL, no solamente los registros cargados en el navegador.

Debe funcionar correctamente con bibliotecas pequeñas y grandes.

## 12. Diseño de escritorio

Mantener la estructura actual y añadir una barra cronológica en el extremo derecho de la galería.

Distribución conceptual:

```text
┌───────────────────────────────────────────────────────────────┐
│ Photos         Buscar fotografías               Subir    ○   │
├──────────────┬─────────────────────────────────────┬──────────┤
│              │ Fotografías                        │          │
│ Fotografías  │ [ Años | Meses | Fotos ]   Densidad │  2026    │
│ Álbumes      │                                     │   Dic.   │
│              │ Diciembre de 2026                   │   Nov.   │
│ Favoritos    │ ┌────────┬──────┬─────────┬──────┐ │   Oct.   │
│ Archivo      │ │  Foto  │ Foto │  Foto   │ Foto │ │   Sep.   │
│ Papelera     │ ├────────┴──┬───┴──────┬──┴──────┤ │   Ago.   │
│              │ │   Foto    │   Foto   │  Foto   │ │          │
│ Importaciones│ └───────────┴──────────┴─────────┘ │  2025    │
│ Configuración│                                     │  2024    │
│              │ Noviembre de 2026                   │  2023    │
│              │ ┌───────────┬────────┬───────────┐ │  2022    │
│              │ │   Foto    │  Foto  │   Foto    │ │  2021    │
│              │ └───────────┴────────┴───────────┘ │          │
│              │                                     │ Sin fecha│
└──────────────┴─────────────────────────────────────┴──────────┘
```

La representación es orientativa.

Adaptar las dimensiones a la implementación actual y al sistema de diseño.

## 13. Barra cronológica derecha

Características:

- Ancho orientativo entre 64 y 88 px.
- Integración natural con el layout.
- Posición persistente durante el desplazamiento.
- Años ordenados de más reciente a más antiguo.
- Meses visibles del año activo.
- Indicador del periodo seleccionado.
- Tipografía discreta.
- Color primario para el periodo activo.
- Compatibilidad con tema claro y oscuro.
- Áreas de interacción suficientes.
- Desplazamiento independiente cuando existan muchos años.

Evitar tarjetas decorativas, sombras fuertes y elementos visuales innecesarios.

No reducir excesivamente el espacio de la galería.

Mostrar únicamente periodos existentes en el catálogo autorizado.

Incluir un acceso a fotografías sin fecha conocida cuando existan.

## 14. Navegación por años y meses

Al seleccionar un año:

- Expandir sus meses disponibles.
- Navegar al periodo correspondiente.
- Actualizar el indicador.
- Obtener únicamente los registros necesarios.
- Conservar el contexto.

Si no existen fotografías en diciembre, utilizar el mes disponible más reciente.

Al seleccionar un mes:

- Navegar directamente a su contenido.
- Actualizar el periodo activo.
- Mantener el orden cronológico.
- Evitar peticiones redundantes.
- Mostrar un estado de carga localizado.

No cargar todos los años intermedios.

Por ejemplo, saltar de diciembre de 2026 a marzo de 2008 debe consultar directamente el periodo de destino.

## 15. Sincronización con el desplazamiento

Mientras el usuario se desplaza por la galería:

- Detectar el periodo visible.
- Actualizar el año activo.
- Actualizar el mes activo.
- Mantener sincronizada la barra derecha.
- Evitar bucles entre desplazamiento programático y estado.
- Evitar renderizados innecesarios.

Evaluar IntersectionObserver para detectar los encabezados temporales.

## 16. Navegación rápida

Implementar navegación rápida mediante arrastre o una interacción equivalente.

Durante la interacción:

- Mostrar el periodo objetivo.
- Evitar una petición por cada movimiento.
- Controlar las actualizaciones.
- Confirmar el salto al finalizar o mediante una estrategia medida.

Debe existir una alternativa mediante teclado y selección directa.

No depender exclusivamente del arrastre.

## 17. Niveles de visualización

Añadir un control segmentado:

Años | Meses | Fotos

### Vista de años

Mostrar los años disponibles mediante portadas visuales.

Cada año incluirá:

- Año.
- Fotografía representativa.
- Cantidad real de elementos.
- Estado alternativo si no existe miniatura disponible.

Seleccionar un año abrirá su vista de meses.

No descargar todas las fotografías del año para seleccionar una portada.

### Vista de meses

Mostrar los meses disponibles del año seleccionado.

Cada mes incluirá:

- Nombre.
- Portada representativa.
- Cantidad real de elementos.

Seleccionar un mes abrirá su galería.

Permitir regresar a años y cambiar de año.

### Vista de fotografías

Conservar la galería actual.

Reutilizar:

- MediaGrid.
- MediaCard.
- galleryRows.
- Componentes existentes.

Mantener:

- Filas justificadas.
- Agrupación temporal.
- Selección múltiple.
- Visor.
- Favoritos.
- Acciones existentes.
- Estados de procesamiento.

No añadir nombres de archivos debajo de todas las miniaturas.

## 18. Densidad de fotografías

Incorporar tres preferencias:

- Compacta: altura objetivo aproximada de 140 px.
- Normal: altura objetivo aproximada de 200 px.
- Amplia: altura objetivo aproximada de 260 px.

Adaptar los valores al espacio disponible.

En móvil, evaluar:

- Compacta: cuatro columnas.
- Normal: tres columnas.
- Amplia: dos columnas.

No deformar las imágenes.

Reutilizar el algoritmo de distribución existente.

Persistir únicamente la preferencia visual mediante los mecanismos actuales de configuración.

No almacenar credenciales ni información privada en localStorage.

## 19. Experiencia móvil y tablet

No mostrar permanentemente la barra derecha de escritorio en pantallas estrechas.

Implementar una alternativa compacta:

- Indicador del periodo actual.
- Selector de año.
- Selector de mes.
- Drawer o diálogo accesible.
- Salto directo.
- Indicador temporal durante desplazamientos rápidos cuando aporte valor.

Conservar la navegación inferior existente.

Respetar áreas seguras.

Evitar desbordamientos horizontales.

Mantener áreas táctiles adecuadas.

No superponer controles innecesarios sobre las fotografías.

## 20. Contratos y consultas cronológicas

Inspeccionar los contratos, entidades, índices y consultas existentes.

Diseñar el conjunto mínimo de consultas que permita obtener:

- Años disponibles.
- Meses disponibles.
- Cantidad de elementos por periodo.
- Referencias autorizadas a portadas representativas.
- Cantidad de elementos sin fecha conocida.
- Punto de entrada paginado a un periodo.

Utilizar contratos compartidos, tipados y validados.

No devolver listas completas de fotografías en el resumen cronológico.

Evitar consultas N+1.

No exponer rutas físicas de archivos.

Las consultas deberán respetar exactamente las reglas de autorización y visibilidad del catálogo.

## 21. Coherencia de fechas

Inspeccionar cómo se gestionan actualmente:

- Fecha de captura.
- Fecha local.
- Zona horaria.
- Fecha de importación.
- Fecha de modificación.
- Correcciones del usuario.
- Procedencia de metadatos.

Utilizar la fecha de captura efectiva según las reglas existentes.

Garantizar que backend y frontend agrupen los elementos de manera coherente.

No utilizar automáticamente la fecha de importación como fecha de captura.

No inventar fechas.

Mantener una agrupación independiente para elementos sin fecha conocida.

Probar especialmente:

- Fotografías tomadas cerca de medianoche.
- Cambios de mes.
- Cambios de año.
- Diferencias de zona horaria.
- Fechas idénticas.
- Fechas antiguas.
- Correcciones realizadas por el usuario.

No implementar todavía el modelo de fechas aproximadas correspondiente a la fase 03.

## 22. Paginación y salto temporal

Mantener paginación por cursor.

Evaluar consultas por intervalo temporal compatibles con el catálogo actual.

La ordenación deberá ser determinista.

Utilizar un identificador estable para resolver empates de fecha.

Permitir continuar navegando hacia periodos anteriores y posteriores.

Evitar:

- Duplicación de registros.
- Pérdida de elementos.
- Saltos incorrectos.
- Cursores inválidos.
- Offsets excesivamente grandes.
- Descarga de periodos intermedios.
- Respuestas obsoletas.

Cancelar peticiones obsoletas cuando el usuario cambie rápidamente de periodo.

Proteger el estado frente a respuestas que lleguen fuera de orden.

## 23. Conservación del contexto

Al abrir una fotografía y regresar desde el visor, conservar:

- Año.
- Mes.
- Modo de visualización.
- Densidad.
- Posición de desplazamiento.
- Filtros aplicables.
- Elemento desde el que se abrió el visor.

Evaluar parámetros de URL para representar el contexto temporal.

Comprobar la navegación hacia atrás y adelante del navegador.

No almacenar listas completas de fotografías en localStorage.

No introducir un gestor global de estado si las herramientas existentes son suficientes.

## 24. Reutilización futura

Diseñar los componentes cronológicos para que puedan reutilizarse posteriormente en:

- Favoritos.
- Álbumes.
- Archivo.
- Resultados de búsqueda.
- Centro de organización.

La primera implementación se centrará en la galería principal.

No extender automáticamente la funcionalidad a todas las secciones.

No mostrar conteos globales incorrectos cuando exista un filtro activo.

## 25. Seguridad

Mantener el aislamiento actual entre usuarios.

Aplicar las mismas reglas de autorización del catálogo a:

- Conteos.
- Años.
- Meses.
- Portadas.
- Miniaturas.
- Identificadores.
- Consultas paginadas.

Un usuario no debe poder conocer la existencia, cantidad, fechas ni identificadores de fotografías ajenas.

Preparar una separación razonable entre consultas y reglas de autorización para facilitar la evolución futura.

No implementar todavía la biblioteca familiar compartida.

## 26. Rendimiento

Evaluar los índices y planes de ejecución de PostgreSQL.

Utilizar EXPLAIN ANALYZE sobre datos de prueba cuando corresponda.

No añadir índices indiscriminadamente.

Medir:

- Tiempo de consulta del resumen cronológico.
- Tiempo de salto temporal.
- Cantidad de peticiones.
- Registros transferidos.
- Renderizados.
- Cantidad de elementos multimedia en el DOM.
- Consumo de memoria.
- Comportamiento durante desplazamientos prolongados.

Probar progresivamente catálogos sintéticos de:

- 1.000 registros.
- 10.000 registros.
- 50.000 registros.
- 100.000 registros.

Utilizar archivos multimedia representativos.

No generar cantidades innecesarias de archivos físicos.

Evaluar virtualización o ventanas de contenido únicamente cuando las mediciones demuestren su necesidad.

Registrar hardware, condiciones, metodología y resultados.

No presentar objetivos de rendimiento como mediciones reales.

## 27. Accesibilidad

Comprobar:

- Navegación por teclado.
- Focus-visible.
- Nombres accesibles.
- Lectura del periodo seleccionado.
- Contraste.
- Alternativa al arrastre.
- Controles táctiles.
- Tema claro y oscuro.
- prefers-reduced-motion.
- Gestión del foco en diálogos.

No comunicar el periodo activo exclusivamente mediante color.

## 28. Casos especiales

Probar:

- Biblioteca vacía.
- Una fotografía.
- Un año.
- Un mes.
- Años discontinuos.
- Meses discontinuos.
- Fotografías sin fecha.
- Fotografías antiguas.
- Fechas futuras según las reglas existentes.
- Miles de fotografías en un mismo mes.
- Fechas idénticas.
- Vídeos.
- Miniaturas pendientes.
- Miniaturas fallidas.
- Correcciones de fechas.
- Importaciones durante la navegación.
- Cambios rápidos de periodo.
- Pérdida de conexión.
- Sesión expirada.
- Acceso no autorizado.

## 29. Componentes reutilizables

Inspeccionar los componentes existentes.

Evaluar nombres y responsabilidades como:

- TimelineNavigation.
- TimelineYear.
- TimelineMonth.
- TimelinePeriodPicker.
- TimelineOverview.
- GalleryViewSwitcher.
- GalleryDensityControl.
- useMediaTimeline.

Estos nombres son orientativos.

No crear todos los componentes automáticamente.

Extraer responsabilidades únicamente cuando esté justificado.

Mantener la lógica de consulta separada de la presentación visual.

No duplicar la galería existente.

## 30. Evidencias visuales

Generar capturas reales con datos sintéticos.

Comprobar como mínimo:

1. Galería de escritorio con cronología.
2. Año expandido.
3. Mes seleccionado.
4. Vista de años.
5. Vista de meses.
6. Densidad compacta.
7. Densidad normal.
8. Densidad amplia.
9. Tema oscuro.
10. Selector cronológico móvil.
11. Fotografías sin fecha.
12. Biblioteca vacía.

Utilizar las resoluciones definidas en el sistema de diseño existente.

Comprobar escritorio, tablet y móvil.

Utilizar la infraestructura de pruebas disponible.

No instalar herramientas adicionales si ya existe una alternativa adecuada.

Guardar las evidencias relevantes dentro de la estructura documental existente.

No incluir información personal ni credenciales.

## 31. Pruebas obligatorias

Añadir pruebas unitarias, de integración y de interfaz según corresponda.

Verificar:

- Agrupación por año y mes.
- Coherencia de fechas.
- Conteos.
- Portadas.
- Autorización.
- Paginación.
- Salto directo.
- Cancelación de peticiones.
- Conservación del contexto.
- Densidad.
- Diseño responsive.
- Compatibilidad con funcionalidades existentes.

Ejecutar los comandos de calidad definidos por el repositorio:

- Formato.
- Lint.
- Comprobación de tipos.
- Pruebas unitarias.
- Pruebas de integración.
- Compilación.
- Migraciones cuando corresponda.
- Auditoría de dependencias cuando corresponda.

No desactivar pruebas para obtener resultados satisfactorios.

Registrar cualquier prueba que no pueda ejecutarse y su motivo.

## 32. Criterios de aceptación

La fase 01 estará lista para aprobación cuando:

- La cronología utilice el catálogo completo autorizado.
- Se pueda saltar directamente a cualquier periodo disponible.
- No sea necesario descargar los periodos intermedios.
- El indicador activo se sincronice con la galería.
- La navegación rápida funcione sin peticiones excesivas.
- Las vistas de años, meses y fotografías funcionen.
- Las portadas y cantidades sean reales.
- La densidad sea ajustable.
- El contexto se conserve al regresar del visor.
- El diseño aprobado permanezca intacto.
- La experiencia móvil sea intuitiva.
- Las fechas desconocidas se gestionen correctamente.
- No existan fugas de información entre usuarios.
- Las mediciones de rendimiento estén documentadas.
- Las pruebas sean satisfactorias.
- Existan capturas reales.
- La documentación esté actualizada.

No declarar la fase terminada únicamente porque compile.

## Resultados de la fase

Implementada en develop y pendiente de aprobación. La galería principal conserva las filas justificadas, la selección y el visor. La navegación por tiempo queda limitada a Fotografías sin filtros. Favoritos, álbumes, archivo, papelera y búsquedas siguen usando sus consultas existentes. El servidor privado, los archivos originales, el modelo de autorización y las versiones de npm se conservan.

### Uso y archivos

- **Años** muestra portadas y cantidades. Al seleccionar un año se abren sus meses. **Fotos** conserva la galería y permite elegir tres densidades. En escritorio, la cronología lateral sigue el desplazamiento y permite saltar a un año, a uno de sus meses o a los archivos sin fecha.
- El control rápido muestra el destino durante el arrastre y realiza el salto al soltar. Con teclado se elige con las flechas y se confirma con Intro o Espacio. Bajo 1100 px, el botón con el periodo actual abre un diálogo con año, mes y confirmación. Cuando se abre un mes, hay controles para los periodos vecinos y para volver a la galería completa.
- La vista y el periodo quedan en la URL. El historial conserva el elemento inicial y su desplazamiento al abrir el visor. La densidad es la única preferencia que se añade a localStorage.
- Piezas web en `TimelineNavigation.tsx`, `TimelineNavigation.module.css`, `useMediaTimeline.ts`, `LibraryPage.tsx` y la rejilla y visor existentes. API en `media/timeline.ts`, `catalog.ts` y `routes.ts`. Esquemas, cliente Fetch y OpenAPI describen el resumen y los campos de cursor.

### Seguridad, datos y migración

El resumen y la página usan el propietario autenticado. La cronología excluye archivados y papelera, y las portadas se limitan a miniaturas disponibles de la misma biblioteca. Las pruebas verifican que otra cuenta no obtiene resultados del mes ajeno. Las fechas se agrupan y ordenan por fecha local de captura si existe y por instante UTC en su ausencia. La importación solo desempata los elementos sin fecha mediante la clave existente. Se verificaron medianoche, cambio de año, fechas iguales, una fecha local sin instante y la corrección manual de una fecha.

La [migración 1760000012000](../../apps/api/src/database/migrations/1760000012000-media-timeline.ts) crea únicamente el índice parcial de la biblioteca. Su reversión retira ese índice. Se ejecutó contra PostgreSQL aislado. Consulta el [ADR 018](../adr/018-cronologia-catalogo.md) para el contrato, la justificación y el bloqueo de escrituras durante la creación.

### Pruebas y evidencias visuales

- Pasaron 90 pruebas con la suite completa en Docker y PostgreSQL dedicado. Las regresiones cubren conteos, portadas disponibles o ausentes, acceso entre cuentas, precisión y cambios de fecha, saltos, cancelación de peticiones obsoletas, cursor del grupo sin fecha y persistencia de densidad.
- Edge 158 mostró 38 originales JPEG sintéticos en un Compose local. Se comprobó el salto, el diálogo móvil, la vuelta del visor con Escape y el regreso al mismo elemento al avanzar y retroceder en el historial. No hubo desbordamiento horizontal en las ocho resoluciones del sistema de diseño, probadas en ambos temas.
- Para la comprobación cotidiana se reutiliza el `npm run dev` activo. Vite sirvió la ruta `/library` y el componente de cronología en el puerto 5173. La API respondió lista y exigió una sesión para consultar la cronología.

| Vista                              | Evidencia                                                                                                                                                       |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Galería y cronología en escritorio | [Claro](../evidence/timeline/galeria-escritorio.png) y [oscuro](../evidence/timeline/galeria-oscura.png)                                                        |
| Año expandido y mes elegido        | [Año expandido](../evidence/timeline/anho-expandido.png) y [marzo de 2008](../evidence/timeline/mes-seleccionado.png)                                           |
| Niveles visuales                   | [Años](../evidence/timeline/vista-anhos.png) y [meses](../evidence/timeline/vista-meses.png)                                                                    |
| Densidades                         | [Compacta](../evidence/timeline/densidad-compacta.png), [normal](../evidence/timeline/densidad-normal.png) y [amplia](../evidence/timeline/densidad-amplia.png) |
| Tablet y móvil                     | [Galería en tablet](../evidence/timeline/galeria-tablet.png) y [selector móvil](../evidence/timeline/selector-movil.png)                                        |
| Estados especiales                 | [Sin fecha conocida](../evidence/timeline/sin-fecha.png) y [biblioteca vacía](../evidence/timeline/biblioteca-vacia.png)                                        |

### Rendimiento reproducible

[Script de medición](../../apps/api/tests/timeline-benchmark.ts) con PostgreSQL 18 sobre Docker Desktop Linux, portátil Intel Core i7-1355U, 6 CPU y aproximadamente 3,8 GiB disponibles en Docker. Datos sintéticos repartidos en 226 meses con archivados, papelera y fechas desconocidas. Quince muestras por operación tras calentamiento, páginas de 24 y salto a marzo de 2008. Los tiempos incluyen la consulta y la proyección en Node. La serie se ejecutó en una máquina de desarrollo con otros contenedores en marcha y muestra variación entre muestras.

```sh
docker compose -p photos-timeline-bench --profile test run -T --build --rm tools sh -lc 'npm run build:packages && npm exec -- tsx apps/api/tests/timeline-benchmark.ts'
```

| Filas sintéticas | Resumen mediana / p95 | Salto mediana / p95 | Primera página mediana / p95 |
| ---------------: | --------------------: | ------------------: | ---------------------------: |
|            1.000 |       6,61 / 13,14 ms |      5,01 / 8,37 ms |               2,82 / 5,18 ms |
|           10.000 |      13,92 / 31,17 ms |      4,27 / 6,01 ms |               3,99 / 5,34 ms |
|           50.000 |    109,06 / 250,94 ms |     8,10 / 33,50 ms |              6,93 / 42,67 ms |
|          100.000 |      54,05 / 77,68 ms |      2,15 / 2,80 ms |               2,00 / 3,27 ms |

En 100.000 filas se enviaron **18.559 bytes** de resumen JSON y 24 elementos para el salto. En PostgreSQL, `EXPLAIN ANALYZE` confirmó el índice para la primera página y el salto, con 0,122 y 0,129 ms de ejecución SQL respectivamente y páginas en caché. El ensayo preliminar sin el índice descartó 99.559 filas en el salto a marzo de 2008 y motivó la migración.

En el navegador, el salto a marzo de 2008 hizo **una petición de catálogo**. La última muestra tardó 122,5 ms hasta observar el encabezado en el DOM, con sondeo cada 100 ms. La galería pasó de 24 miniaturas y 133 elementos DOM a 38 miniaturas y 199 elementos DOM tras paginar los originales de prueba.

El ensayo de desplazamiento abrió un solo mes con 900 filas sintéticas y sus estados de miniatura alternativa. Doce desplazamientos cargaron doce páginas adicionales en 1,92 s, con 24 lotes de mutaciones DOM y 24 cálculos de layout observados por Edge. El DOM pasó de 166 a 1.750 elementos y de 24 a 312 fichas. El espacio ocupado por objetos JavaScript fue de 12,8 MB al inicio y 12,5 MB al final. Las dos lecturas no describen el pico de memoria. El ensayo mide actualizaciones del DOM, sin contabilidad individual de renders de React ni coste de decodificar cientos de imágenes.

### Límites y aprobación

Se corrigió una regresión reproducida durante el desplazamiento de la biblioteca local. El límite general de solicitudes podía agotarse con las miniaturas y bloquear el catálogo. Las miniaturas y vistas previas conservan la autorización original y ahora usan un límite independiente. Si una página falla, se puede reintentar al final de la lista sin perder los elementos cargados. La verificación posterior recorrió 417 elementos en 18 páginas y cargó 417 miniaturas en el entorno de desarrollo, tanto en escritorio como en un viewport móvil de 390 × 844. Ambas ejecuciones llegaron al mensaje de fin sin respuestas 429 ni excepciones en el navegador.

Quedan por verificar otros motores, lectores de pantalla y dispositivos físicos. El catálogo grande se evaluó con filas sintéticas y no con 100.000 imágenes físicas. Se conserva la carga diferida y la paginación. La virtualización queda sujeta a mediciones de una sesión larga con una muestra mayor de imágenes decodificadas.

Sin commit de integración ni versión de esta fase. Se propone un incremento MINOR cuando se autorice una publicación que incorpore la funcionalidad. La fase 02 requiere aprobación explícita.
