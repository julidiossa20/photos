---
name: architecture-maintenance
description: 'Usa esta skill al evaluar una dependencia, una tecnología nueva o un cambio en los límites del monorepo.'
---

# architecture-maintenance

1. Mapea los paquetes y sus consumidores. Preserva contratos, evita ciclos y deja las entidades y secretos en la API.
2. Compara la solución directa con dependencias nuevas. Evalúa mantenimiento, licencia, volumen y seguridad. Informa del coste y pide autorización si el impacto es relevante.
3. Mantén responsabilidades concretas y reutiliza lógica solo cuando haya duplicación real. Documenta decisiones duraderas en ADR y actualiza docs/architecture.md.
4. Tras cambiar una frontera, comprueba los builds y pruebas de ambos consumidores y revisa docs/roadmap.md.
5. Mantén las exportaciones públicas como puntos de composición y los módulos internos organizados por dominio. Revisa archivos grandes por responsabilidad, complejidad y acoplamiento. Comprueba los consumidores antes de retirar una exportación o consolidar código compartido.
