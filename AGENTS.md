# Photos

Photos es una base reutilizable para web, API y Android. Prioriza soluciones sencillas, explícitas, seguras y fáciles de probar. Usa npm Workspaces, Node 24, TypeScript estricto, React, Vite, React Router, CSS nativo, Fetch, Express, TypeORM, PostgreSQL, Zod, Capacitor y Docker Compose.

- `apps/web` contiene la interfaz React y la plataforma Android. `apps/api` contiene el monolito modular. `packages/shared` define contratos portables y `packages/api-client` encapsula Fetch. `infrastructure/nginx` gestiona el punto de entrada web.
- Conserva las capas existentes y las fronteras entre módulos. Usa nombres descriptivos en inglés para código, español para documentación e interfaz. Usa Biome para lint y formato, y TypeScript estricto para comprobar tipos.
- En cada frontend, `main.tsx` arranca la aplicación y `App.tsx` ensambla proveedores y rutas. Sitúa pantallas, formularios y estilos propios en `components/pages/<dominio>`, layouts y bloques reutilizados en `components/views`, primitivas locales en `components/core` y primitivas de varias aplicaciones en `packages/ui`. Coloca sincronización reutilizable en `hooks`, estado compartido en `store` y comunicación HTTP en `services` cuando exista esa responsabilidad. Crea solo los directorios que se usan.
- En el backend, registra rutas por dominio. Deja la adaptación HTTP y la validación en rutas y esquemas, las reglas y transacciones en servicios, y las consultas complejas en módulos de persistencia. Conserva los permisos y la identidad efectiva en el servidor. Un `index.ts` público expone la interfaz del módulo y ensambla dependencias.
- Mantén `packages/shared` portable y `packages/api-client` como entrada compatible para web y Android. Los clientes por dominio usan el mismo transporte y contexto de sesión. Las aplicaciones pueden consumir paquetes comunes y los paquetes comunes no importan aplicaciones. Evita ciclos y capas que solo reenvían llamadas. Revisa responsabilidades cuando un archivo acumule funciones de dominios distintos y justifica los módulos extensos por cohesión.
- Justifica cualquier dependencia por necesidad, mantenimiento, compatibilidad, seguridad, licencia e impacto. Prefiere APIs nativas. Evita frameworks CSS (incluido Tailwind), gestores externos de estado, librerías de formularios, Axios y TanStack Query.
- Mantén cambios enfocados. Justifica cambios arquitectónicos en un ADR. Evita funcionalidades no solicitadas y modificaciones ajenas a la tarea.
- Respeta los mecanismos de autenticación, autorización, CSRF, cifrado y configuración. Guarda secretos fuera del repositorio. Usa migraciones revisadas, `synchronize: false` y pruebas con PostgreSQL dedicado. Verifica los datos en riesgo antes de cambiar el esquema.
- Docker Compose es la ruta principal. El [README](README.md) reúne los comandos de contenedores, compilación, lint, formato, tipos, pruebas y Android.
- Antes de entregar, ejecuta las comprobaciones pertinentes y cubre las regresiones observables. Usa `npm run test:quick` para ciclos cortos y el perfil `test` de Compose para verificar integración con PostgreSQL.
- Consulta las instrucciones de cada app, [docs](docs/architecture.md) y las skills en `.agents/skills/` según la tarea. Los [ADR](docs/adr) y el [roadmap](docs/roadmap.md) registran decisiones e integraciones pendientes.
- Para la evolución funcional, lee la [guía](docs/evolution/README.md), el [plan maestro](docs/evolution/master-plan.md), el [progreso](docs/evolution/progress.md) y la especificación de la fase activa. Actualiza su ficha, el progreso, las evidencias y el changelog. Presenta cada fase para aprobación antes de iniciar la siguiente.
- Desarrolla cada cambio funcional junto con su documentación técnica y sus artículos de ayuda. Usa la [guía de usuario](docs/user-guide/README.md) como fuente única del centro de ayuda. Comprueba pasos, ejemplos, atajos, precauciones y límites contra la aplicación, y actualiza las capturas cuando aporten valor. Incluye esa comprobación en el cierre de la funcionalidad.
- Organiza la ayuda por lo que la persona quiere hacer. Usa lenguaje cotidiano y pasos breves. Deja visibles las precauciones que evitan pérdidas y ofrece los detalles avanzados después del recorrido principal. Usa capturas de Photos con datos sintéticos y añade interacciones solo cuando faciliten aprender una tarea.
- Usa [progress.md](docs/evolution/progress.md) como referencia de la fase actual. Después de implementar y probar, presenta el resultado para revisión independiente y aprobación del usuario. Avanza de fase cuando el usuario lo indique.
- El usuario administra Git, las versiones, las publicaciones y los despliegues. Las consultas de Git del asistente son de solo lectura, por ejemplo `git status`, `git diff` y `git log`. Informa al usuario de cualquier problema de ramas o sincronización.

## Flujo obligatorio

Hasta completar la fase 11, limita la lectura a los archivos relevantes, reutiliza lo existente e implementa las decisiones ordinarias del alcance aprobado. Consulta al usuario ante decisiones importantes. Ejecuta las pruebas focalizadas y las comprobaciones pertinentes de formato, tipos y compilación al cierre. Difiere las validaciones amplias y las mejoras no críticas en el [registro único](docs/evolution/pending-fixes.md). Corrige de inmediato los problemas críticos de seguridad, pérdida de datos o funcionamiento.

1. Lee los AGENTS.md aplicables.
2. Inspecciona el código existente y reproduce de forma controlada los fallos que debas corregir.
3. Identifica las skills relevantes.
4. Consulta la documentación relacionada.
5. Comprende el comportamiento requerido antes de editar.
6. Identifica riesgos y dependencias.
7. Define un plan proporcional a la complejidad.
8. Implementa la solución más sencilla que cumple el requisito.
9. Ejecuta las comprobaciones pertinentes y añade pruebas para las regresiones relevantes.
10. Revisa seguridad y posibles regresiones.
11. Actualiza documentación y ADR cuando cambien contratos o decisiones.
12. Informa los cambios, las pruebas ejecutadas, sus resultados y los pendientes verificables.

Una tarea termina cuando funciona desde su entrada habitual y se han comprobado los criterios de aceptación alcanzables. Solicita autorización explícita antes de operaciones destructivas. Mantén los secretos fuera del repositorio.
