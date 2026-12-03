# API Express

- Declara rutas y middleware del endpoint en `routes.ts` de su módulo. Cuando el flujo lo necesite, el controlador adapta HTTP y valida con Zod, y el servicio aplica reglas y usa TypeORM. Extrae un repositorio cuando encapsule consultas con complejidad concreta.
- Mantén middleware transversal en `middlewares` y Swagger/OpenAPI en `docs`. Usa `app.ts` para ensamblar los módulos de forma explícita.
- Conserva `createApp` separado del arranque. Usa los errores con código público, identificadores de petición y logging estructurado sin credenciales.
- Verifica identidad y permisos en el servidor. Mantén rotación y revocación en transacciones, Argon2id y validación de JWT. Conserva los canales separados.
- Cambia PostgreSQL mediante entidades y migraciones revisadas. Usa parámetros, restricciones y un rol de aplicación con permisos mínimos.
- Actualiza OpenAPI y usa Supertest. Ejecuta la suite con un PostgreSQL de pruebas dedicado. Consulta [seguridad](../../docs/security.md) y [base de datos](../../docs/database.md).
