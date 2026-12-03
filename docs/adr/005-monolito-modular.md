# Monolito modular Express

**Estado** — Aceptado.

## Contexto

Auth, usuario y health operan sobre una base común.

## Decisión

Separar HTTP y lógica por módulos dentro de un proceso Express.

## Alternativas consideradas

Microservicios y capas arquitectónicas fijas.

## Consecuencias

Los módulos se prueban juntos y evolucionan con fronteras pequeñas.
