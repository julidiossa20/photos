# TypeORM y PostgreSQL

**Estado** — Aceptado.

## Contexto

Sesiones concurrentes necesitan transacciones e integridad referencial.

## Decisión

Usar DataSource, EntitySchema, migraciones versionadas y synchronize false.

## Alternativas consideradas

Persistencia sin SQL o sincronización automática del esquema.

## Consecuencias

El historial de migraciones forma parte de cada entrega.
