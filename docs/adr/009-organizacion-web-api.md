# Organización de web y API

**Estado** — Aceptado.

## Contexto

El mapa de rutas, las pantallas y el layout compartían un archivo de React. El ensamblado de Express también contenía handlers y configuración HTTP. Queremos que cada flujo se pueda seguir desde una entrada conocida.

## Decisión

En web, `components/core` contiene piezas básicas, `components/views` bloques compartidos y `components/pages` pantallas con sus archivos propios. `routes`, `hooks`, `store` y `services` contienen responsabilidades compartidas fuera de la presentación. El estado de sesión usa Context.

En la API, montamos los módulos explícitamente desde `app.ts`. Dentro del módulo, extraemos controladores, servicios y persistencia según la responsabilidad que ya existe en el código. La documentación y el middleware HTTP común viven fuera de los módulos.

## Alternativas consideradas

Mantener los dos archivos de entrada como punto de implementación principal, o aplicar un árbol obligatorio de capas a cada módulo.

## Consecuencias

Las URLs se encuentran en los archivos de rutas y la lógica se localiza por pantalla o módulo. Los cambios transversales tienen una ubicación explícita y los flujos sencillos necesitan menos archivos.
