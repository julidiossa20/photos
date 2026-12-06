# Fase 02 · Carpetas virtuales y álbumes

## 1. Contexto y autorización

Photos v0.2.0 ha sido publicada.

Las fases 00 y 01 han sido integradas según la confirmación del usuario.

Se autoriza comenzar la fase 02 del plan maestro de evolución funcional: Carpetas virtuales y álbumes.

El objetivo es proporcionar una experiencia intuitiva, jerárquica, eficiente y segura para organizar grandes bibliotecas de fotografías y vídeos.

No realizar otro rediseño general.

No implementar funcionalidades de fases posteriores.

No incrementar automáticamente la versión del producto.

La futura versión prevista para esta fase es v0.3.0, pero su preparación y publicación requerirán autorización expresa.

## 2. Inspección inicial

Antes de realizar cambios:

- Lee AGENTS.md.
- Lee las skills correspondientes.
- Consulta docs/evolution/README.md.
- Consulta docs/evolution/master-plan.md.
- Consulta docs/evolution/progress.md.
- Consulta la especificación de la fase 02.
- Revisa las evidencias de las fases anteriores.
- Revisa el sistema de diseño.
- Revisa los ADR.
- Revisa CHANGELOG.md.
- Revisa la política de versionado.
- Comprueba el tag y la Release v0.2.0.
- Comprueba las ramas main y develop.
- Comprueba el estado de Git.
- Comprueba que develop incorpora los cambios publicados en main.

Trabaja en develop.

Conserva los cambios locales existentes.

Si existen divergencias, conflictos o problemas relevantes, informa antes de realizar operaciones que puedan afectar al trabajo existente.

Inspecciona especialmente:

- Entidades de álbumes.
- Relaciones entre álbumes y medios.
- Migraciones existentes.
- API de álbumes.
- Contratos compartidos.
- Componentes de álbumes.
- Galería.
- Selección múltiple.
- Visor.
- Navegación cronológica.
- Herramientas de exportación.
- Autorización.
- Pruebas existentes.

No reconstruyas funcionalidades que ya están implementadas correctamente.

## 3. Objetivos de producto

Permitir al usuario:

- Crear estructuras jerárquicas de carpetas.
- Crear subcarpetas.
- Organizar álbumes dentro de carpetas.
- Mover álbumes entre carpetas.
- Mover carpetas dentro de otras carpetas.
- Añadir fotografías y vídeos a varios álbumes.
- Organizar contenido mediante selección múltiple.
- Buscar carpetas y álbumes.
- Personalizar portadas.
- Navegar intuitivamente por la estructura.
- Consultar cantidades reales.
- Reorganizar su biblioteca sin modificar los archivos originales.

La organización debe funcionar con bibliotecas pequeñas y con miles de álbumes y grandes cantidades de contenido multimedia.

## 4. Principios fundamentales

Distinguir claramente:

### Archivo original

Objeto físico almacenado mediante el sistema actual.

Debe conservar su integridad, hash y ubicación administrada por el motor de almacenamiento.

### Elemento multimedia

Registro lógico del catálogo asociado al archivo original y sus metadatos.

### Álbum

Colección lógica de elementos multimedia.

Un elemento multimedia puede pertenecer a varios álbumes.

### Carpeta virtual

Contenedor lógico de carpetas y álbumes.

Las carpetas no contendrán directamente elementos multimedia.

Las fotografías se organizarán mediante álbumes.

Una carpeta podrá contener:

- Subcarpetas.
- Álbumes.

Un álbum no podrá contener otros álbumes ni carpetas.

Una carpeta o álbum tendrá una única ubicación jerárquica.

Un álbum podrá existir en la raíz sin pertenecer a una carpeta.

La jerarquía virtual no deberá reflejarse físicamente en el almacenamiento de originales.

Mover o renombrar una carpeta no deberá mover archivos originales.

No duplicar archivos al añadir fotografías a diferentes álbumes.

## 5. Modelo de datos

Inspecciona el modelo existente y propone la ampliación mínima necesaria.

Evalúa un modelo de lista de adyacencia para representar carpetas jerárquicas mediante una referencia opcional a la carpeta padre.

Como referencia conceptual, una carpeta podría incluir:

- Identificador.
- Propietario según el modelo actual.
- Identificador opcional de carpeta padre.
- Nombre.
- Descripción opcional.
- Referencia opcional de portada.
- Fecha de creación.
- Fecha de actualización.

Los álbumes existentes podrán incorporar una referencia opcional a una carpeta.

Estos campos son orientativos.

Adapta los nombres y tipos a las convenciones del repositorio.

No introduzcas una segunda entidad de álbumes.

Reutiliza la relación existente entre álbumes y elementos multimedia.

Mantén las restricciones de unicidad necesarias para evitar asociaciones duplicadas.

Evalúa:

- Integridad referencial.
- Índices.
- Restricciones.
- Consultas jerárquicas.
- Límites de profundidad.
- Concurrencia.
- Eliminación.
- Autorización.

No introduzcas modelos complejos como nested sets, closure tables o materialized paths sin demostrar su necesidad.

Documenta la decisión técnica.

## 6. Migraciones y compatibilidad

Conservar todos los álbumes existentes.

Después de la migración, los álbumes existentes deberán aparecer en la raíz de la sección Álbumes, salvo que el modelo actual ya disponga de una estructura equivalente.

No modificar:

- Archivos originales.
- Hashes.
- Metadatos de captura.
- Identificadores multimedia.
- Asociaciones existentes.
- Favoritos.
- Archivo.
- Papelera.
- Historial de importaciones.

La migración debe ser compatible con los datos existentes.

Prueba la migración utilizando una base de datos sintética que represente una instalación anterior.

Documenta:

- Cambios de esquema.
- Compatibilidad.
- Consideraciones de despliegue.
- Procedimiento de recuperación.
- Limitaciones de reversión.

No ejecutes migraciones sobre producción.

No utilices synchronize para modificar el esquema.

## 7. Integridad de la jerarquía

Impedir:

- Que una carpeta sea su propio padre.
- Que una carpeta se mueva dentro de uno de sus descendientes.
- La creación de ciclos.
- Referencias a carpetas inexistentes.
- Referencias a carpetas de otros usuarios.
- Álbumes asociados a carpetas no autorizadas.
- Jerarquías inválidas por operaciones concurrentes.

La validación de ciclos debe realizarse en el backend.

No confiar únicamente en las restricciones de la interfaz.

Las operaciones de movimiento deberán utilizar transacciones cuando sea necesario.

Evalúa una estrategia de bloqueo que impida que dos movimientos concurrentes generen una jerarquía inválida.

Define un límite razonable de profundidad y documéntalo.

No introduzcas complejidad innecesaria.

## 8. Nombres y descripciones

Permitir nombres con:

- Espacios.
- Acentos.
- Caracteres Unicode.
- Números.
- Nombres en diferentes idiomas.

Validar:

- Longitud.
- Nombres vacíos.
- Caracteres de control.
- Normalización.
- Espacios innecesarios.
- Colisiones de nombres.

Propón una política consistente para nombres repetidos dentro de la misma carpeta.

No confundir nombres virtuales con rutas del sistema de archivos.

No utilizar nombres de carpetas o álbumes para construir rutas físicas de originales.

Las descripciones deberán tratarse como texto no confiable.

No permitir inyección HTML.

## 9. Contratos y API

Reutilizar la API existente de álbumes y ampliarla de forma compatible cuando corresponda.

Diseñar el conjunto mínimo de operaciones necesarias para:

### Carpetas

- Listar carpetas.
- Obtener una carpeta.
- Crear carpeta.
- Renombrar carpeta.
- Editar descripción.
- Mover carpeta.
- Eliminar carpeta.
- Consultar sus hijos.
- Consultar sus antecesores.
- Consultar su portada.

### Álbumes

- Listar álbumes.
- Crear álbum dentro de una carpeta.
- Mover álbum.
- Renombrar álbum.
- Editar descripción.
- Cambiar portada.
- Añadir elementos multimedia.
- Quitar elementos multimedia.
- Eliminar álbum.
- Consultar contenido paginado.

### Organización

- Buscar carpetas y álbumes.
- Obtener destinos válidos para movimientos.
- Realizar operaciones masivas justificadas.

Los nombres de endpoints deberán respetar las convenciones existentes.

No crear endpoints redundantes.

Utilizar contratos compartidos, tipado estricto y validación.

Las respuestas deberán distinguir errores de validación, conflictos, destinos inválidos y recursos no autorizados según las convenciones de seguridad existentes.

No exponer rutas físicas.

## 10. Vista principal de álbumes

Conservar el layout privado aprobado.

La sección Álbumes incluirá:

- Título.
- Acción Nueva carpeta.
- Acción Nuevo álbum.
- Búsqueda.
- Ordenación.
- Selector de vista cuadrícula/lista.
- Sección Carpetas.
- Sección Álbumes.

Distribución conceptual:

```text
Álbumes                       + Carpeta   + Álbum

[ Buscar carpetas y álbumes          ] [Orden] [Vista]

Carpetas

[ Familia ]   [ Viajes ]   [ Recuerdos ]

Álbumes

[ Portada ]   [ Portada ]   [ Portada ]
  Navidad       Madrid       Infancia
  86 fotos      320 fotos    125 fotos
```

Las carpetas se mostrarán antes que los álbumes.

No introducir tarjetas decorativas excesivas.

Mantener las fotografías como protagonistas.

No utilizar emojis como iconos de interfaz.

Reutilizar el sistema de iconografía existente.

## 11. Representación visual de carpetas

Cada carpeta podrá mostrar:

- Icono de carpeta.
- Nombre.
- Cantidad de carpetas o álbumes.
- Portada opcional cuando esté disponible.
- Menú contextual.

Las cantidades deberán ser reales.

Distinguir entre cantidades directas y cantidades recursivas.

No presentar la suma de elementos de diferentes álbumes como cantidad de archivos únicos.

Evitar consultas costosas para calcular estadísticas que no sean necesarias en la vista actual.

La carpeta debe distinguirse visualmente de un álbum.

## 12. Representación visual de álbumes

Conservar el diseño actual de álbumes.

Cada álbum deberá mostrar:

- Portada.
- Nombre.
- Cantidad de elementos.
- Menú contextual.

Mantener proporciones consistentes.

Reutilizar miniaturas existentes.

No descargar originales para mostrar portadas.

Mostrar un estado alternativo cuando el álbum esté vacío o su portada no esté disponible.

No generar copias físicas adicionales únicamente para utilizar una fotografía como portada.

## 13. Navegación jerárquica

Al entrar en una carpeta, mostrar breadcrumbs.

Ejemplo:

Álbumes / Viajes / España

Cada nivel deberá permitir regresar directamente a su ubicación.

La navegación deberá utilizar rutas compatibles con React Router.

Permitir:

- Abrir una carpeta mediante su URL.
- Recargar la página.
- Utilizar atrás y adelante.
- Regresar desde un álbum.
- Recuperar el contexto anterior.
- Mantener preferencias de visualización.

No depender exclusivamente de estados temporales en memoria para identificar la carpeta actual.

Gestionar correctamente carpetas eliminadas, movidas o no autorizadas.

En móvil, adaptar los breadcrumbs sin provocar desbordamientos.

## 14. Explorador jerárquico

Implementar un componente reutilizable para seleccionar carpetas y navegar por destinos.

Debe permitir:

- Expandir carpetas.
- Contraer carpetas.
- Seleccionar destinos.
- Acceder a la raíz.
- Identificar la ubicación actual.
- Mostrar destinos inválidos como no seleccionables.
- Buscar destinos cuando resulte necesario.

Utilizarlo especialmente en los diálogos de movimiento.

Evalúa si conviene incorporarlo también como panel plegable en la sección Álbumes.

No añadir permanentemente otro sidebar que reduzca innecesariamente el espacio de las fotografías.

No cargar toda la jerarquía si su tamaño no lo justifica.

## 15. Creación de carpetas y álbumes

Reutilizar los componentes de diálogo existentes.

### Nueva carpeta

Campos:

- Nombre.
- Descripción opcional.
- Ubicación.

La ubicación predeterminada será la carpeta actual.

### Nuevo álbum

Campos:

- Nombre.
- Descripción opcional.
- Ubicación.

La ubicación predeterminada será la carpeta actual.

Después de crear un álbum, permitir añadir fotografías desde el catálogo.

Mantener:

- Validación.
- Estados de carga.
- Prevención de envíos duplicados.
- Gestión de errores.
- Gestión del foco.
- Accesibilidad.

No mostrar formularios de creación permanentemente encima de la colección de álbumes.

## 16. Movimiento de carpetas y álbumes

Implementar una acción Mover a carpeta.

El diálogo deberá mostrar:

- Elementos seleccionados.
- Ubicación actual.
- Explorador de destinos.
- Posibilidad de mover a la raíz.
- Confirmación.
- Errores reales.

No permitir mover una carpeta dentro de sí misma o de sus descendientes.

No permitir destinos no autorizados.

Conservar las asociaciones multimedia.

Mover una carpeta deberá conservar toda su estructura descendiente.

Mover un álbum no deberá modificar sus fotografías.

Permitir movimiento múltiple cuando sea compatible con las operaciones existentes.

Definir claramente si una operación masiva es atómica o puede producir resultados parciales.

No ocultar fallos parciales.

## 17. Arrastrar y soltar

Evaluar una interacción de arrastrar y soltar para reorganizar carpetas y álbumes.

Debe ser complementaria al diálogo Mover a carpeta.

No depender exclusivamente del arrastre.

Debe existir una alternativa mediante teclado y controles táctiles.

No introducir una dependencia externa únicamente para implementar esta interacción sin justificarla.

Si la complejidad compromete la estabilidad de la fase, priorizar el diálogo de movimiento y documentar el arrastre como mejora posterior.

No implementar controles visuales de arrastre que no funcionen.

## 18. Añadir fotografías a álbumes

Reutilizar la selección múltiple existente de la galería.

El flujo deberá permitir:

1. Seleccionar fotografías y vídeos.
2. Pulsar Añadir a álbum.
3. Buscar álbumes.
4. Navegar por carpetas.
5. Seleccionar uno o varios álbumes.
6. Crear un álbum cuando corresponda.
7. Confirmar.
8. Mostrar el resultado real.

Las asociaciones deberán ser idempotentes.

Si una fotografía ya pertenece a un álbum, no crear una asociación duplicada.

No duplicar archivos originales.

No modificar fechas ni metadatos.

Para grandes selecciones, definir límites razonables y operaciones por lotes.

Mostrar progreso cuando una operación lo requiera.

No implementar todavía el sistema general de selección de todos los resultados correspondiente a la fase 04.

## 19. Contenido de un álbum

Mantener la galería de fotografías existente.

La vista de álbum incluirá:

- Nombre.
- Descripción opcional.
- Cantidad de elementos.
- Breadcrumbs.
- Acción Añadir fotografías.
- Menú contextual.
- Galería.
- Selección múltiple.
- Acceso al visor.

Reutilizar:

- MediaGrid.
- MediaCard.
- Visor multimedia.
- Selección existente.
- Preferencias de densidad.
- Componentes cronológicos cuando sean compatibles.

La cronología dentro de un álbum, si se incorpora, deberá utilizar exclusivamente su contenido autorizado.

No mostrar conteos de la biblioteca general dentro del álbum.

No duplicar la implementación de la galería.

Mantener paginación por cursor.

## 20. Portadas personalizadas

Permitir elegir una fotografía como portada de álbum.

La portada deberá corresponder a un elemento autorizado perteneciente al álbum.

Permitir regresar a una portada automática.

Definir una estrategia determinista para la portada automática.

Priorizar miniaturas disponibles.

Evaluar portadas opcionales de carpetas utilizando contenido autorizado de sus álbumes descendientes.

No realizar consultas recursivas costosas por cada carpeta visible.

Gestionar correctamente:

- Álbum vacío.
- Fotografía eliminada del álbum.
- Fotografía movida a papelera.
- Miniatura pendiente.
- Miniatura fallida.
- Cambio de permisos.
- Movimiento de álbumes o carpetas.

Si una portada deja de ser válida, utilizar una alternativa segura.

No mostrar una portada privada o no autorizada.

## 21. Búsqueda y ordenación

Permitir buscar carpetas y álbumes por:

- Nombre.
- Descripción, cuando corresponda.

Mostrar la ubicación jerárquica de los resultados.

Ejemplo:

Madrid 2025
Viajes / España

Permitir ordenar por:

- Nombre ascendente.
- Nombre descendente.
- Fecha de creación.
- Fecha de modificación.
- Cantidad de elementos, cuando exista una consulta eficiente.

Definir una ordenación estable.

Mantener coherencia entre paginación y ordenación.

La búsqueda deberá respetar el propietario y las reglas de autorización.

No implementar todavía la búsqueda multimedia avanzada de la fase 07.

## 22. Vista de cuadrícula y lista

Mantener una vista visual de cuadrícula como opción predeterminada.

Incorporar una vista de lista orientada a la organización de grandes cantidades de álbumes.

La vista de lista podrá mostrar:

- Nombre.
- Tipo.
- Cantidad de elementos.
- Fecha de modificación.
- Menú de acciones.

Permitir selección múltiple cuando corresponda.

Persistir únicamente la preferencia visual mediante los mecanismos existentes.

No almacenar información privada del catálogo en localStorage.

## 23. Eliminación segura

Distinguir estrictamente las siguientes operaciones.

### Quitar del álbum

Eliminar únicamente la asociación entre el elemento multimedia y el álbum.

No eliminar el registro multimedia.

No moverlo a papelera.

No eliminar archivos físicos.

### Eliminar álbum

Eliminar el álbum y sus asociaciones.

Conservar las fotografías y vídeos de la biblioteca.

Conservar las asociaciones con otros álbumes.

Mostrar una confirmación explícita que indique que las fotografías no serán eliminadas.

### Eliminar carpeta

Si la carpeta está vacía, permitir eliminarla mediante confirmación.

Si contiene carpetas o álbumes, bloquear la eliminación directa y ofrecer una operación explícita para mover su contenido a la carpeta padre o a otro destino válido antes de eliminarla.

La operación deberá ser transaccional cuando corresponda.

No implementar eliminación recursiva silenciosa.

No eliminar álbumes como consecuencia inesperada de eliminar una carpeta.

### Mover fotografía a papelera

Conservar las reglas existentes del catálogo multimedia.

No confundir esta acción con quitar una fotografía del álbum.

No introducir eliminación física automática.

## 24. Descarga y exportación

Inspeccionar las herramientas de exportación existentes.

Evaluar su reutilización para descargar un álbum completo.

Conservar:

- Autorización.
- Integridad.
- Originales.
- Metadatos.
- Límites.
- Procesamiento mediante streams cuando corresponda.

No cargar álbumes completos en memoria.

No crear un segundo motor de exportación.

Si la descarga de álbumes requiere una ampliación arquitectónica importante, documentarla y coordinarla con la fase 09.

No mostrar acciones de descarga que no estén implementadas.

## 25. Experiencia móvil

Mantener la navegación inferior aprobada.

Adaptar:

- Cuadrícula de carpetas.
- Cuadrícula de álbumes.
- Vista de lista.
- Breadcrumbs.
- Menús contextuales.
- Creación.
- Movimiento.
- Selección de destinos.
- Selección múltiple.

Utilizar diálogos o drawers compatibles con el sistema de diseño.

Respetar áreas seguras.

No provocar desbordamiento horizontal.

Mantener controles táctiles adecuados.

No exigir arrastrar elementos para reorganizar la biblioteca.

## 26. Seguridad y autorización

Mantener el aislamiento actual entre usuarios.

Aplicar autorización a:

- Carpetas.
- Álbumes.
- Antecesores.
- Descendientes.
- Portadas.
- Conteos.
- Búsquedas.
- Destinos.
- Movimientos.
- Asociaciones multimedia.
- Descargas.
- Operaciones masivas.

Impedir que un usuario pueda conocer la existencia o estructura de carpetas ajenas.

No confiar en identificadores proporcionados por el frontend.

Validar todas las relaciones en el backend.

Probar accesos directos mediante identificadores de otros usuarios.

Conservar las protecciones actuales de autenticación, sesiones, CSRF y transporte.

## 27. Preparación para la futura biblioteca familiar

La fase 11 incorporará una biblioteca familiar común y permisos granulares.

La implementación actual debe evitar dificultar esa evolución.

Mantener una separación clara entre:

- Identidad del usuario.
- Organización de la biblioteca.
- Propiedad.
- Autorización.
- Asociaciones multimedia.

No implementar todavía:

- Álbumes compartidos.
- Invitaciones.
- Permisos por correo electrónico.
- Herencia de permisos.
- Álbumes restringidos.
- Cambios de propiedad.
- Acceso familiar común.

No modificar el modelo actual de autorización sin aprobación.

Documentar cualquier decisión que deba revisarse cuando se implemente la fase 11.

## 28. Compatibilidad con futuras importaciones

La fase 05 permitirá conservar opcionalmente estructuras de carpetas durante las importaciones.

Diseñar las operaciones de creación de carpetas y álbumes para que puedan reutilizarse posteriormente desde servicios de importación.

No implementar todavía:

- Conversión automática de carpetas físicas.
- Importación jerárquica.
- Clasificación automática.
- Creación masiva de álbumes desde Google Takeout.

No asumir que las carpetas de Google Takeout representan álbumes.

Conservar la procedencia existente.

## 29. Rendimiento

Evaluar el comportamiento con:

- 100 carpetas.
- 1.000 carpetas.
- 1.000 álbumes.
- 10.000 álbumes.
- Catálogos de hasta 100.000 elementos multimedia.
- Álbumes con miles de elementos.
- Jerarquías profundas dentro del límite definido.

Utilizar datos sintéticos.

No generar cantidades innecesarias de archivos físicos.

Medir:

- Listado de carpetas.
- Listado de álbumes.
- Navegación jerárquica.
- Breadcrumbs.
- Búsqueda.
- Selección de destinos.
- Movimiento.
- Conteos.
- Carga de portadas.
- Adición masiva de fotografías.
- Consultas SQL.
- Cantidad de peticiones.
- Consumo de memoria cuando corresponda.

Evitar consultas N+1.

Evaluar EXPLAIN ANALYZE sobre datos de prueba.

Añadir índices únicamente cuando exista justificación.

No cargar todo el catálogo para seleccionar una portada o calcular un contador.

Utilizar paginación o carga progresiva cuando sea necesario.

No introducir cachés distribuidas ni servicios adicionales.

## 30. Pruebas obligatorias

Añadir pruebas unitarias, de integración y de interfaz según corresponda.

Verificar como mínimo:

### Jerarquía

- Creación en raíz.
- Creación de subcarpetas.
- Renombrado.
- Movimiento.
- Movimiento a raíz.
- Movimiento con descendientes.
- Prevención de ciclos.
- Prevención de autorreferencias.
- Movimientos concurrentes.
- Límite de profundidad.
- Destinos inexistentes.

### Álbumes

- Compatibilidad con álbumes anteriores.
- Creación dentro de carpetas.
- Movimiento.
- Cambio de portada.
- Álbum vacío.
- Paginación.
- Eliminación segura.

### Asociaciones

- Fotografía en varios álbumes.
- Adición repetida.
- Adición masiva.
- Eliminación de una asociación.
- Conservación del original.
- Conservación de otros álbumes.
- Fallos parciales cuando correspondan.

### Seguridad

- Acceso cruzado entre usuarios.
- Conteos no autorizados.
- Portadas no autorizadas.
- Búsqueda de carpetas ajenas.
- Movimiento a carpetas ajenas.
- Asociación de fotografías ajenas.
- Eliminación no autorizada.

### Interfaz

- Breadcrumbs.
- Recarga.
- Atrás y adelante.
- Vista cuadrícula.
- Vista lista.
- Búsqueda.
- Ordenación.
- Diálogos.
- Selección múltiple.
- Estados vacíos.
- Estados de carga.
- Estados de error.
- Tema claro.
- Tema oscuro.
- Escritorio.
- Tablet.
- Móvil.
- Navegación mediante teclado.

### Migraciones

- Migración desde el esquema anterior.
- Conservación de álbumes.
- Conservación de asociaciones.
- Integridad referencial.
- Compatibilidad de datos.

Ejecutar los comandos de calidad definidos por el repositorio.

No desactivar pruebas.

No ocultar resultados fallidos.

## 31. Evidencias visuales

Generar capturas reales utilizando datos sintéticos.

Comprobar:

1. Vista principal de álbumes con carpetas.
2. Carpeta abierta.
3. Subcarpetas.
4. Breadcrumbs.
5. Vista de lista.
6. Búsqueda con ubicación de resultados.
7. Diálogo Nueva carpeta.
8. Diálogo Nuevo álbum.
9. Diálogo Mover a carpeta.
10. Selección de destinos.
11. Selección múltiple.
12. Añadir fotografías a varios álbumes.
13. Cambio de portada.
14. Confirmación de eliminación.
15. Carpeta vacía.
16. Álbum vacío.
17. Tema oscuro.
18. Vista móvil.
19. Diálogo de movimiento móvil.
20. Galería dentro de un álbum.

Utilizar las herramientas de pruebas existentes.

Guardar las evidencias relevantes dentro de la estructura documental del proyecto.

No utilizar fotografías personales ni información sensible.

## 32. Criterios de aceptación

La fase estará lista para aprobación cuando:

- Las carpetas y subcarpetas funcionen correctamente.
- Los álbumes existentes se conserven.
- Los álbumes puedan organizarse jerárquicamente.
- Las carpetas y álbumes puedan moverse de forma segura.
- No puedan generarse ciclos.
- Una fotografía pueda pertenecer a varios álbumes.
- No se dupliquen archivos originales.
- Las operaciones de eliminación sean claras y seguras.
- Las portadas funcionen correctamente.
- La búsqueda y ordenación sean coherentes.
- La navegación jerárquica sea intuitiva.
- La experiencia móvil sea funcional.
- El diseño aprobado permanezca intacto.
- No existan fugas de información entre usuarios.
- Las migraciones estén verificadas.
- Las pruebas sean satisfactorias.
- El rendimiento esté documentado.
- Existan evidencias visuales reales.
- La documentación esté actualizada.

No declarar la fase terminada únicamente porque compile.

## 33. Documentación

Actualizar:

- docs/evolution/phase-02-folders-albums.md.
- docs/evolution/progress.md.
- docs/roadmap.md cuando corresponda.
- docs/design-system.md cuando corresponda.
- CHANGELOG.md, exclusivamente en Unreleased.

Registrar:

- Diseño funcional.
- Diseño técnico.
- Modelo de datos.
- Migraciones.
- Contratos.
- Decisiones.
- Pruebas.
- Evidencias.
- Rendimiento.
- Limitaciones.
- Problemas pendientes.
- Estado de aprobación.

Crear un ADR únicamente si existe una decisión arquitectónica que lo justifique.

Actualizar las skills existentes cuando haya patrones nuevos y consolidados.

No duplicar el plan maestro.

No marcar una fase como aprobada o integrada sin confirmación real.

## 34. Restricciones

No realizar:

- Cambios en la infraestructura.
- Despliegues en producción.
- Desarrollo Android.
- Implementación de inteligencia artificial.
- Cambios del modelo familiar.
- Etiquetas correspondientes a la fase 03.
- Centro de organización de la fase 04.
- Importaciones inteligentes de la fase 05.
- Eliminación física automática.
- Refactorizaciones generales innecesarias.
- Actualizaciones de dependencias no relacionadas.

No introducir servicios externos.

Mantener el código limpio, sencillo, modular y reutilizable.

## 35. Versionado

La versión publicada de referencia es v0.2.0, pendiente de comprobar en el repositorio al comenzar.

Durante esta fase:

- Mantener la versión actual de los manifiestos.
- Registrar cambios en Unreleased.
- No preparar automáticamente v0.3.0.
- No crear tags.
- No publicar releases.
- No realizar commits, pushes, merges ni despliegues sin autorización explícita.

Al finalizar, presentar los cambios que podrían formar parte de v0.3.0.

Esperar autorización para preparar la versión.

## 36. Informe final

Presentar en español:

1. Resumen ejecutivo.
2. Funcionalidades implementadas.
3. Funcionalidades reutilizadas.
4. Modelo de datos definitivo.
5. Migraciones.
6. Contratos y API.
7. Cambios visuales.
8. Capturas reales.
9. Pruebas ejecutadas.
10. Resultados de rendimiento.
11. Seguridad.
12. Compatibilidad con datos existentes.
13. Documentación actualizada.
14. Limitaciones.
15. Problemas pendientes.
16. Estado de la fase.
17. Recomendación para aprobación.

## 37. Primera acción

Comienza inspeccionando el repositorio y actualizando la especificación Markdown de la fase 02.

Presenta primero:

- Diagnóstico del sistema actual de álbumes.
- Funcionalidades que se reutilizarán.
- Modelo de datos propuesto.
- Estrategia de migración.
- Propuesta visual.
- Reglas de movimiento y eliminación.
- Riesgos.
- Plan de implementación.

La aprobación del alcance de la fase permite comenzar su preparación, pero cualquier decisión arquitectónica importante que no esté contemplada deberá presentarse para revisión antes de implementarla.

Una vez completada la implementación y sus validaciones, detente.

No comiences la fase 03.

El objetivo es conseguir un sistema de organización jerárquica intuitivo, seguro, eficiente y preparado para grandes bibliotecas familiares.

## Diagnóstico y decisiones de preparación

La Release v0.2.0 es una prepublicación y referencia el commit `f601d0b` de `origin/main`. El contenido de `develop` (`71ad098`) coincide con el de esa revisión. El directorio estaba limpio. No se requiere integrar ramas para trabajar.

Se conservan `albums`, `album_media`, la carga y retirada de fotos, la selección de la galería, el visor, su cronología y la procedencia Takeout. Hasta ahora los álbumes eran planos y el listado antiguo tenía un límite de 200. El exportador portable v1 conserva álbumes y membresías. La recuperación de carpetas utilizará la copia coordinada de PostgreSQL. La descarga de álbum completo y la exportación portable de toda la jerarquía se evaluarán con almacenamiento en la fase 09.

Se propone una lista de adyacencia en PostgreSQL, con claves foráneas compuestas por propietario y hasta 12 niveles de carpetas. Los álbumes se migran a raíz mediante una columna nullable. La jerarquía se valida bajo un bloqueo transaccional por propietario. Una carpeta conserva todos sus descendientes al moverla. La papelera y los originales quedan fuera de estas operaciones. Crear una carpeta con un nombre normalizado ya usado en el mismo nivel se rechaza. Los álbumes existentes conservan sus nombres, incluso cuando coinciden. El listado y la búsqueda muestran la ubicación para distinguirlos.

La vista de álbumes conserva las portadas cuadradas. Las carpetas tienen un icono y conteos directos. El explorador de destinos carga los niveles a demanda. Los movimientos múltiples se aplican de forma atómica. Para eliminar una carpeta con contenido se confirma un destino y se traslada su contenido en la misma transacción. Las portadas manuales pertenecen a su álbum y la portada automática usa la última miniatura disponible. Se deja el arrastre y la portada de carpeta como decisiones posteriores dentro de la evolución.

Se validarán claves foráneas, datos previos, concurrencia, paginación, acceso entre propietarios, movimientos y selección masiva. Los planes SQL se medirán con datos sintéticos y se obtendrán capturas en navegadores de escritorio, tablet y móvil.

## Resultados de la fase

**Estado** — Implementada en `develop`, pendiente de aprobación. La referencia de partida es la prepublicación [v0.2.0](https://github.com/julidiossa20/photos/releases/tag/v0.2.0). Al comienzo, `develop` y `main` tenían el mismo contenido y un historial distinto por los commits de integración. La versión de los manifiestos se mantuvo.

### Uso y compatibilidad

Desde **Álbumes** se pueden crear carpetas y álbumes en la ubicación actual o elegir otra al crear. Cada carpeta tiene una URL directa y enlaces a sus antecesores. La búsqueda abarca nombres y descripciones y muestra la ubicación de cada resultado. La cuadrícula es la vista inicial. La lista muestra la fecha de modificación y el navegador recuerda la preferencia visual.

El menú del álbum o la carpeta permite mover, editar o eliminar. También se pueden marcar varios elementos y usar **Mover selección**. Al retirar una carpeta con contenido se elige adónde trasladarlo. La galería, el visor, la navegación cronológica de Fotografías, la creación de álbumes desde agrupaciones de Takeout y los originales usan los flujos existentes. Desde la selección de la galería o desde **Información** en el visor se pueden buscar y añadir archivos a varios álbumes, incluso creando un álbum durante la selección.

### Modelo, API y seguridad

- `album_folders` añade propietario, padre opcional, nombre, descripción y fechas. `albums` añade `folder_id` y fechas. La tabla `album_media` conserva su esquema y las referencias. Los álbumes anteriores aparecen en la raíz y reciben la fecha de migración como fecha de incorporación al nuevo esquema.
- La migración `1760000013000` conserva los ID, portadas configuradas y membresías. Sus índices y claves foráneas impiden referencias a carpetas de otros propietarios. El bloqueo transaccional por propietario impide ciclos concurrentes. El árbol admite hasta 12 niveles.
- `GET /api/v1/albums/organization` devuelve hasta 40 carpetas o álbumes por página, antecesores y ubicación. Admite búsqueda, tipo y orden por nombre o fecha con desempate por ID. Los conteos de carpetas corresponden a sus hijos directos. El catálogo del álbum conserva su paginación por cursor.
- Las operaciones autenticadas vigentes de `/albums` se amplían con `/folders`, `/organization/move` y `/organization/memberships`. Un movimiento es atómico. La adición es idempotente por lote de hasta 100 archivos en hasta 20 álbumes. Si el primer lote se completó y el siguiente falla, se indica cuántos archivos se procesaron.
- Se conserva el modelo privado por cuenta. Las mutaciones web usan CSRF y la comprobación de sesión existentes. Una portada manual debe ser una foto visible del álbum. Para portadas sin miniatura disponible se elige la alternativa disponible en el álbum según `sort_at` e ID. Los álbumes vacíos muestran el icono.

Consulta el [ADR de carpetas virtuales](../adr/019-carpetas-virtuales.md) y el contrato [OpenAPI](../../apps/api/src/docs/openapi.ts).

### Migración y recuperación

En desarrollo, el arranque habitual comprueba y ejecuta las migraciones. Para una instalación existente, verifica primero la copia coordinada de PostgreSQL y el volumen multimedia. Prepara la actualización con la cuenta de migración y comprueba la puesta en marcha con una copia aislada. El rol de aplicación solo requiere permisos de lectura y escritura sobre `album_folders`. [Despliegue](../deployment.md) · [Copia y recuperación](../backup.md)

La reversión SQL retira las carpetas, sus referencias y las nuevas fechas. Si hace falta conservar la jerarquía tras una incidencia, restaura la copia coordinada. La exportación portable v1 conserva álbumes y membresías, con ubicaciones planas. No se realizaron migraciones en producción.

### Pruebas y evidencias visuales

- La suite completa pasó 94 pruebas en 10 archivos con PostgreSQL 18 dedicado. Las regresiones añadidas cubren la migración desde un esquema anterior, profundidad, paginación, conflictos concurrentes, búsqueda por descripción, aislamiento, lotes idempotentes, selección de portada y conservación del original. La primera corrida detectó una simulación incompleta del cliente en una prueba del visor. Una repetición con la misma base reutilizó la cuenta de administración de la corrida anterior. La ejecución final utilizó una base nueva y pasó.
- Pasaron el lint, TypeScript y la compilación. Biome comprobó el formato global en una copia temporal con finales LF. La comprobación directa en el checkout de Windows detectó archivos previos con CRLF. Los archivos modificados se verificaron por separado.
- Las capturas son de Chrome con una instancia Vite, API y PostgreSQL aislados, a 1366 × 920, 820 × 1040 y 390 × 844. Se usaron paisajes sintéticos. Se ejercitaron enlaces directos, recarga, atrás y adelante, persistencia de vista, Escape, selector, cambios de portada y comprobación de desbordamiento.

| Flujo                        | Evidencias                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Navegación, lista y búsqueda | [Raíz](../evidence/organization/01-raiz.png) · [Carpeta](../evidence/organization/02-carpeta.png) · [Subcarpetas y ruta](../evidence/organization/03-subcarpetas-y-ruta.png) · [Lista](../evidence/organization/04-lista.png) · [Búsqueda](../evidence/organization/05-busqueda.png)                                                              |
| Creación y movimiento        | [Nueva carpeta](../evidence/organization/06-nueva-carpeta.png) · [Nuevo álbum](../evidence/organization/07-nuevo-album.png) · [Selección múltiple](../evidence/organization/08-seleccion-multiple.png) · [Mover](../evidence/organization/09-mover.png) · [Destino](../evidence/organization/10-destino.png)                                      |
| Álbum y visor                | [Carpeta vacía](../evidence/organization/11-carpeta-vacia.png) · [Álbum vacío](../evidence/organization/12-album-vacio.png) · [Galería](../evidence/organization/13-galeria-album.png) · [Portada manual](../evidence/organization/14-portada-manual.png) · [Varios álbumes en el visor](../evidence/organization/15-varios-albumes-en-visor.png) |
| Confirmación y tamaños       | [Retirar carpeta](../evidence/organization/16-confirmacion.png) · [Oscuro](../evidence/organization/17-oscuro.png) · [Tablet](../evidence/organization/18-tablet.png) · [Móvil](../evidence/organization/19-movil.png) · [Mover en móvil](../evidence/organization/20-mover-movil.png)                                                            |

### Rendimiento

Medición local en PostgreSQL 18 con 100.000 registros multimedia sintéticos, 8.000 asociaciones en el álbum a 12 niveles y 40 resultados por página. Se ejecutaron 10 repeticiones por lectura. Los tiempos incluyen la consulta y el procesamiento de su respuesta dentro de Node. Las escrituras no incluyen la carga de archivos.

| Operación                                            | 100 carpetas y 1.000 álbumes | 1.000 carpetas y 10.000 álbumes |
| ---------------------------------------------------- | ---------------------------: | ------------------------------: |
| Abrir raíz, mediana                                  |                      5,07 ms |                         9,80 ms |
| Abrir carpeta profunda con conteo y portada, mediana |                     31,65 ms |                        32,91 ms |
| Buscar desde la raíz, mediana                        |                     36,67 ms |                        15,06 ms |
| Paginar álbumes, mediana                             |                      4,33 ms |                        10,83 ms |
| Seleccionar destino, mediana                         |                      3,68 ms |                         4,14 ms |
| Mover 20 álbumes, mediana                            |                     11,49 ms |                         4,69 ms |
| Insertar 2.000 asociaciones, una corrida             |                    174,37 ms |                       148,22 ms |

`EXPLAIN (ANALYZE, BUFFERS)` mostró 41 filas entregadas por el plan de la raíz, con 7,39 ms y 344 bloques en caché en la primera escala y 9,66 ms y 503 bloques en la segunda. El proceso de medición alcanzó 98 MiB de RSS al finalizar. La raíz usa una consulta, abrir una carpeta añade una consulta de antecesores, y la búsqueda global resuelve las rutas de la página en conjunto. Las miniaturas usan peticiones autenticadas y carga diferida. La RAM de PostgreSQL, redes lentas y caché fría no forman parte de estas cifras.

### Alcance pendiente y aprobación

Quedan para una revisión posterior las portadas de carpetas, arrastrar y soltar, y la ordenación global por cantidad si se justifica un índice o resumen apropiado. La exportación portable de toda la jerarquía y la descarga de un álbum completo se evaluarán en la fase 09. La validación visual se realizó en un motor web con tamaños emulados. Queda por probar otro motor, un dispositivo físico y un lector de pantalla.

Revisar el recorrido **crear carpeta → crear o mover álbum → añadir una foto desde el visor** y aprobar la fase si coincide con el flujo esperado. La preparación de la versión y el inicio de la fase siguiente requieren confirmación.

## Revisión final previa a v0.3.0

- **Integración.** GitHub confirmó el 6 de diciembre que `develop` (`13e3314`) aporta el commit de esta fase y `main` (`f601d0b`) tiene cuatro commits de integración exclusivos. El árbol de `main` coincide con el de la base común `71ad098`, por lo que las diferencias de contenido corresponden a la fase 02. La comprobación de tres vías con las referencias locales no mostró conflictos. El CI de `main` pasó y `13e3314` no registra ejecuciones. [Comparación](https://github.com/julidiossa20/photos/compare/main...develop) · [CI de main](https://github.com/julidiossa20/photos/actions/runs/47465573881)
- **Paginación.** Se reprodujeron filas repetidas al cambiar las posiciones entre peticiones. El cliente conserva una fila por tipo e ID, actualiza sus datos al volver a recibirla y avanza con el desplazamiento del servidor incluso si la página completa se superpone. Se mantiene la paginación por desplazamiento. Si otra sesión modifica la colección, una fila puede saltarse o conservar una posición antigua. **Actualizar lista** y **Actualizar destinos** vuelven a la primera página. La evidencia usa dos sesiones del mismo propietario para crear, renombrar, eliminar y mover elementos entre lecturas.
- **Visor.** Se reprodujo una consulta de membresías de la foto anterior cuando terminaba una escritura después de cambiar de imagen. La escritura confirmada conserva los archivos y álbumes seleccionados al pulsar el botón. El visor aborta las lecturas al cambiar de foto y descarta las respuestas tardías. La regresión verifica la navegación en ambos sentidos, el reinicio de la selección y la escritura sobre la foto de origen.
- **Migración y recuperación.** La prueba usa las migraciones originales de usuarios, medios y álbumes en un esquema aislado. Comprueba el álbum, su portada, la membresía, el SHA-256 y los bytes del original. `photos_app` recibe permisos de consulta, inserción, actualización y eliminación de carpetas. El rol carece de permiso para vaciar la tabla. Para recuperar la jerarquía se restaura la copia coordinada de PostgreSQL y el volumen. El formato portable v1 recoge álbumes y membresías en plano. [Copia y recuperación](../backup.md) · [Fase 09](phase-09-storage.md#exportación-portable-de-la-jerarquía)
- **Validación.** Pasaron 61 pruebas rápidas y 95 pruebas en 11 archivos con PostgreSQL 18 dedicado. Git fija LF en archivos de texto, conserva CRLF para los scripts `.bat` y detecta las capturas como binarias. Pasaron el formato global de Biome en Windows y en el contenedor Linux, lint, TypeScript y compilación.

Las portadas de carpetas, arrastrar y soltar, ordenar por cantidad, descargar un álbum completo y exportar la jerarquía siguen aplazados. Las capturas anteriores documentan los flujos principales. Las pruebas de esta revisión aportan la evidencia de concurrencia y navegación rápida.

El cierre sigue pendiente de aprobación final. La preparación de `v0.3.0`, su integración tras el CI y su publicación manual siguen el [procedimiento de versionado](../versioning.md). El [seguimiento](progress.md) registra la transición cuando exista evidencia.
