# 032 · Sistema de diseño compartido y criterios de presentación

Estado propuesto para revisión.

## Sistema de diseño

Las aplicaciones web compartían una paleta con superficies verdes y cada módulo CSS repetía colores, radios y alturas. `packages/ui/src/theme.css` pasa a ser la única fuente de tokens: colores semánticos para tema claro y oscuro, tipografía, espaciado de 4/8/12/16/24/32 px, radios de 8 a 14 px, alturas de control (40 px en escritorio, 44 px táctil), sombras, movimiento, capas y puntos de corte de referencia. Los nombres existentes se conservan y cambian de valor; los nuevos se añaden como alias, de modo que Documents, Home y el portal heredan la paleta sin cambios de código. El verde queda reservado a identidad, acción principal, navegación activa y selección. El visor y las presentaciones usan tokens `--viewer-*` siempre oscuros.

Las primitivas nuevas (`Stepper`, `ChoiceCard`, `SelectableTile`, `Card`, `FormField`, `ActionBar`, `SummaryLayout`, `Breadcrumbs`, `Switch`, `Tooltip` y `FilePicker`) se añaden a `packages/ui` junto a las existentes. Usan CSS Modules y APIs nativas (radio, checkbox con `role="switch"`, `dialog`, consultas de contenedor); no se añade ninguna dependencia. Inter se usa si está instalada localmente; no se descarga de una CDN. Cada aplicación adopta las primitivas de forma gradual. [Sistema de diseño](../design-system.md)

## Criterios de presentación

Una presentación especial sigue guardando la lista aprobada y su orden (ADR 028): el criterio solo propone candidatas. La configuración JSONB admite ahora un campo opcional `search` con el criterio usado (rango exacto, rango anual con cruce de año, mes o día de todos los años, carpeta, álbum, etiquetas, favoritas o nombre) y su orden, para reabrir el asistente con el mismo filtro. No requiere migración: las presentaciones existentes no tienen `search` y se validan igual.

La búsqueda se resuelve en el servidor con la identidad efectiva y los mismos filtros de disponibilidad. `POST /presentations/matches` pagina resultados; `POST /presentations/matches/all` devuelve los identificadores de todas las coincidencias hasta 1000 para **Seleccionar todas las coincidencias** sin depender de la página visible; `POST /presentations/sort` reordena una selección y descarta las fotos ya no disponibles. Los rangos anuales se comparan por mes y día: si el inicio es posterior al fin, el rango cruza el año; el 29 de febrero solo coincide con fotos de ese día. Guardar sigue exigiendo la confirmación al activar o cambiar la selección.

Alternativa descartada: guardar el criterio como selección dinámica. Publicaría fotos nuevas sin revisión y rompería la garantía de ADR 028 de que solo se comparte lo aprobado.
