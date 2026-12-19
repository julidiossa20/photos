# ADR 022 · Centro de ayuda desde la guía Markdown

## Decisión

Authentication sirve `/auth/help` y sus artículos después de iniciar sesión. El buscador admite toda la guía o una sección de Photos, Documents, Home o Mi cuenta. Las aplicaciones enlazan a su sección o al artículo pertinente. Nginx redirige los enlaces web anteriores de `/help` al portal. Android puede abrir la ayuda incluida en su WebView.

Vite compila los capítulos de `docs/user-guide` con `markdown-it` 15.0.3, una dependencia de compilación con licencia MIT y tipos incluidos. Conserva tablas, listas y enlaces de la guía sin mantener un segundo formato editorial. El parser se ejecuta al construir el frontend y la instalación reportó cero vulnerabilidades conocidas.

La compilación desactiva el HTML crudo, permite un conjunto explícito de elementos y atributos, y verifica los vínculos internos y sus anclas. Solo admite imágenes de evidencia sintética dentro del directorio previsto y destinos técnicos públicos de una lista explícita. Los tokens se convierten en datos que React monta como elementos y texto. El índice y los artículos se cargan al abrir Ayuda y las búsquedas se ejecutan localmente.

## Consecuencias

La guía Markdown es la fuente de contenido. Los contenedores de compilación web y Android reciben la guía y sus evidencias. Los recursos compilados incluyen material general de ayuda y capturas sintéticas. La sesión protege el acceso a la ruta de la aplicación.

Los ejemplos guiados se generan a partir de las listas numeradas y el resultado del mismo artículo. El componente cambia de paso con estado local y usa las capturas permitidas por el compilador. Un encabezado de tercer nivel que empieza por **Detalles** se muestra como un desplegable en la aplicación. Mantén visibles las advertencias imprescindibles en el cuerpo principal.
