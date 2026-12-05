# Versionado y publicaciones

Photos usa versionado semántico y GitHub Releases. La referencia inicial es [v0.1.0](https://github.com/julidiossa20/photos/releases/tag/v0.1.0), publicada como prepublicación. El [changelog](../CHANGELOG.md) distingue los cambios pendientes de las versiones publicadas.

- PATCH para correcciones compatibles, MINOR para funcionalidades compatibles y MAJOR para cambios incompatibles según el contrato vigente. Mientras la versión sea 0.x, explica los cambios incompatibles de forma explícita en las notas.
- Registra cambios durante el desarrollo en Unreleased. La versión de los manifiestos y del lockfile se actualiza al preparar una publicación autorizada.
- Presenta la versión recomendada y las notas después de aprobar la fase. Espera autorización explícita para publicar.

## Flujo de publicación

1. Prepara la versión en `develop`, sincroniza los manifiestos y el lockfile, actualiza el changelog y ejecuta las comprobaciones.
2. Tras la aprobación y autorización, integra el cambio mediante un pull request de `develop` a `main`. Verifica GitHub Actions y pide autorización para el merge.
3. Crea un tag nuevo sobre el commit de `main` aprobado. Publica el GitHub Release y sincroniza `develop` con `main` cuando estén autorizados esos pasos.

Los tags publicados son permanentes. Los despliegues y publicaciones requieren autorización explícita.
