# Docker Compose

**Estado** — Aceptado.

## Contexto

La base debe correr con requisitos mínimos en el anfitrión.

## Decisión

Ejecutar Nginx, API, PostgreSQL y pruebas con Compose, con volumen y redes privadas en producción.

El desarrollo usa Vite en el anfitrión y Compose Watch para recompilar la API y el worker. La preproducción local arranca imágenes compiladas con la configuración de desarrollo. Cada entorno del portátil tiene un nombre de proyecto y volúmenes propios. El proxy privado del anfitrión usa su propio complemento de Compose. La producción no depende de un anfitrión ni de un orquestador concretos. [ADR 035](035-despliegue-portable.md)

## Alternativas consideradas

Instalar el stack completo en el host u orquestar con Kubernetes.

## Consecuencias

El anfitrión necesita un motor Docker y el despliegue público requiere terminación TLS.
