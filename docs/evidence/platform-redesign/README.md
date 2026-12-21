# Rediseño de la plataforma

Las comparaciones muestran Chromium a 390 px en tema claro. Los ejemplos corresponden a instalaciones aisladas y contienen datos de prueba. En Photos, la captura posterior incluye paisajes generados para mostrar el catálogo con miniaturas.

| Pantalla              | Antes                        | Después                          |
| --------------------- | ---------------------------- | -------------------------------- |
| Portal familiar       | [Antes](portal-antes.png)    | [Después](portal-despues.png)    |
| Biblioteca de Photos  | [Antes](photos-antes.png)    | [Después](photos-despues.png)    |
| Explorador documental | [Antes](documents-antes.png) | [Después](documents-despues.png) |
| Formulario de receta  | [Antes](recetas-antes.png)   | [Después](recetas-despues.png)   |

Otras capturas muestran el [Centro de control en móvil](control-movil.png), el [árbol documental](documents-escritorio.png), la [galería de Photos en tema oscuro](photos-escritorio.png) y los [saldos por moneda en el inicio de Home](home-movil.png).

La matriz de Chromium recorrió 45 rutas de las cuatro aplicaciones en ambos temas y en 320, 375, 390, 768, 1024 y 1440 px. La pasada sin incidencias respetó el límite de peticiones del servidor. El recorrido funcional pasó en Vite, Docker y una configuración de producción aislada. En Vite se verificaron los cuatro WebSocket de un mismo origen y la actualización del CSS compartido sin recargar las páginas.

[Créditos de las portadas](../../../apps/auth-web/public/covers/CREDITS.md).
