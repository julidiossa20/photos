# Docker Compose

**Estado** — Aceptado.

## Contexto

La base debe correr con requisitos mínimos en el anfitrión.

## Decisión

Ejecutar Nginx, API, PostgreSQL y pruebas con Compose, con volumen y redes privadas en producción.

## Alternativas consideradas

Instalar el stack completo en el host u orquestar con Kubernetes.

## Consecuencias

El anfitrión necesita un motor Docker y el despliegue público requiere terminación TLS.
