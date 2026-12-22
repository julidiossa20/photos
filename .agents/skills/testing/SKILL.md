---
name: testing
description: 'Usa esta skill para reproducir una regresión o añadir y ejecutar comprobaciones del monorepo.'
---

# testing

1. Identifica el caso observable que falla. Usa Vitest para lógica, React Testing Library para la interfaz y Supertest para HTTP.
2. Incluye entradas válidas, fallos y límites relevantes. En sesiones comprueba CSRF, roles, rotación, cierre y concurrencia según el cambio.
3. Usa `npm run test:quick` para pruebas sin servicios. Para integración usa el perfil `test` de Docker y verifica que `TEST_DATABASE_URL` apunte a `photos_test`. Comprueba que CI ejecute la suite sin omisiones.
4. Ejecuta primero el caso afectado, luego la suite pertinente. Registra comandos, fallos, skips y regresiones verificadas.
5. Para una reorganización transversal, valida al cierre un arranque real y los recorridos afectados en un navegador con cuentas, originales y PostgreSQL aislados. Incluye la sesión compartida, los permisos, las relaciones y los datos persistidos que crucen módulos.
