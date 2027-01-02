---
name: backend-development
description: 'Usa esta skill al modificar rutas, servicios, middleware o contratos REST de Express.'
---

# backend-development

1. Sigue la ruta hasta el servicio y el repositorio TypeORM. Agrega un repositorio propio cuando encapsule una consulta compleja.
2. Valida body, params y query con Zod. Proyecta los campos públicos, usa errores tipados, registra el evento sin credenciales y conserva requestId.
3. Verifica permisos y sesión en servidor. Actualiza OpenAPI con rutas, esquemas, seguridad y respuestas; cubre casos HTTP con Supertest.
4. Ejecuta test:api con PostgreSQL aislado cuando toque persistencia o sesiones, junto con lint, tipos y build:api.
5. Registra las rutas específicas antes de las paramétricas cuando compartan prefijo. Al dividir un router, conserva el orden del middleware, el momento en que se evalúa el contexto efectivo y los límites de las transacciones. Extrae un repositorio si permite comprender o reutilizar consultas complejas.
