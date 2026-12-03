# Autenticación web y móvil

**Estado** — Aceptado.

## Contexto

La web puede usar cookies same-origin y Android necesita credenciales persistentes.

## Decisión

Cookie HttpOnly con CSRF en web y Bearer con Keystore en Android. Rotación opaca en ambos.

## Alternativas consideradas

Tokens persistentes en el navegador y un flujo de cookies compartido.

## Consecuencias

La lógica de sesión es común y cada cliente conserva su transporte.
