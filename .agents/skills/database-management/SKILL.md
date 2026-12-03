---
name: database-management
description: 'Usa esta skill al cambiar entidades TypeORM, migraciones, seeds o respaldos de PostgreSQL.'
---

# database-management

1. Inspecciona la DataSource y el historial de migraciones. Revisa constraints, índices para consultas reales y transacciones en cambios con varias escrituras.
2. Agrega una migración registrada y revisa el SQL de subida y bajada. Evalúa bloqueos, rollback, copias y efectos en datos existentes.
3. Aplica primero en PostgreSQL de pruebas y verifica la persistencia. Los seeds solo usan credenciales configuradas para desarrollo.
4. Solicita autorización explícita para pérdidas de datos o reversiones destructivas. Consulta docs/database.md para pg_dump y pg_restore.
