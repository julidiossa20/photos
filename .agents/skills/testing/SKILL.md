---
name: testing
description: 'Usa esta skill para reproducir una regresión o añadir y ejecutar comprobaciones del monorepo.'
---

# testing

1. Identifica el caso observable que falla. Usa Vitest para lógica, React Testing Library para la interfaz y Supertest para HTTP.
2. Incluye entradas válidas, fallos y límites relevantes. En sesiones comprueba CSRF, roles, rotación, cierre y concurrencia según el cambio.
3. Usa el perfil test de Docker y la base dedicada photos_test para integración. Verifica que las pruebas dependientes de PostgreSQL realmente corrieron.
4. Ejecuta primero el caso afectado, luego la suite pertinente. Registra comandos, fallos, skips y regresiones verificadas.
