# Capacitor en el workspace web

**Estado** — Aceptado.

## Contexto

Hay una única interfaz para navegador y Android.

## Decisión

Empaquetar el dist de Vite en una WebView y usar un puente de sesión.

## Alternativas consideradas

Otra aplicación React o una aplicación nativa independiente.

## Consecuencias

SDK, firma y validación nativa requieren herramientas de Android.
