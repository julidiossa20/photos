# Biome para lint y formato

**Estado** — Aceptado.

## Contexto

Los workspaces compartían ESLint y Prettier, junto con adaptadores para TypeScript y hooks de React. Queremos reducir herramientas y conservar los comandos de calidad desde la raíz y en Docker.

## Decisión

Adoptar Biome para lint y formato en todo el monorepo. Hacer cumplir las reglas de hooks y conservar TypeScript estricto para los tipos. Excluir las salidas generadas, el proyecto nativo de Android y el lockfile de npm.

## Alternativas consideradas

Mantener los dos analizadores existentes o migrar solo el formateo.

## Consecuencias

Los mismos comandos de npm funcionan con una sola configuración. Biome y ESLint tienen conjuntos de reglas distintos. TypeScript y las pruebas siguen verificando el comportamiento y los contratos de las aplicaciones.
