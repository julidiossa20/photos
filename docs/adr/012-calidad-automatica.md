# Hook de Git y verificación continua

**Estado** — Aceptado.

## Contexto

El monorepo necesita detectar regresiones antes de integrar cambios y conservar la capacidad de preparar partes de un archivo.

## Decisión

Usar un pre-commit nativo e instalable por repositorio. Biome revisa el contenido del índice, y los tipos y pruebas rápidas se comprueban en el directorio de trabajo. GitHub Actions ejecuta la suite completa con PostgreSQL aislado y permisos de solo lectura.

## Alternativas consideradas

Husky, comprobaciones únicamente en CI y Biome `--staged`. En este entorno el último selecciona nombres preparados y lee los archivos del directorio de trabajo. Usar una copia temporal conserva el alcance del índice.

## Consecuencias

El hook usa Node y Git existentes, y la validación completa sigue en CI. Los hooks se activan una vez por clon.
