---
name: frontend-development
description: 'Usa esta skill al cambiar pantallas, formularios, rutas, sesión o estilos en React.'
---

# frontend-development

1. Encuentra la ruta en `routes/AppRoutes.tsx` y la pantalla en `components/pages`. Mantén cerca los archivos propios de cada pantalla y usa `components/core` o `components/views` cuando varias pantallas compartan una pieza. Conserva el estado local cuando corresponda y usa el contexto para la sesión.
2. Reutiliza el contrato Zod y el cliente Fetch. Usa form, labels, FormData y errores accesibles. Declara carga y evita envíos duplicados.
3. Coloca estilos de componente en un CSS Module. Comprueba los dos temas, teclado, foco, móvil, áreas seguras y WebView.
4. Ejecuta test:web, typecheck y build:web. Si cambió una frontera móvil, sincroniza y consulta docs/mobile.md.
5. Separa en `components/pages/<dominio>` las partes de una pantalla que evolucionan juntas, como un visor, formulario o listado. Usa un hook para sincronización con el navegador o el servidor y una función pura para transformaciones. Conserva rutas, estados de foco y orden de la cascada al mover componentes y estilos.
