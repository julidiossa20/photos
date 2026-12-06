# Versionado y publicaciones

El [plan maestro](evolution/master-plan.md#5-plan-maestro-aprobado) fija la versión objetivo de cada fase. El [seguimiento](evolution/progress.md) registra el estado real. Usa PATCH para correcciones compatibles y solicita aprobación si un cambio incompatible obliga a revisar la planificación. El [changelog](../CHANGELOG.md) recoge los cambios en Unreleased durante el desarrollo.

## Preparar una versión

1. Obtén la aprobación final de la fase y la autorización explícita para preparar la versión.
2. Sincroniza las ramas preservando el historial. En `develop`, actualiza la versión raíz en `package.json` y en ambos campos raíz de `package-lock.json`. Mantén los workspaces coherentes con sus entradas del lockfile. Sus versiones internas solo cambian cuando corresponda a esos paquetes. Evita actualizaciones de dependencias ajenas.
3. Mueve las notas correspondientes de Unreleased a un encabezado con el formato `## [X.Y.Z](enlace)` y registra el estado en el seguimiento.
4. Crea o actualiza `.github/release-intent.json`. Para la fase 02 tendría el contenido `{"phase":"02","version":"0.3.0"}`. Ejecuta las comprobaciones y, con autorización, crea el commit `chore(release): prepare v0.3.0`.
5. El responsable verifica el commit preparado, obtiene su árbol con `git rev-parse HEAD^{tree}` y configura la variable de repositorio de Actions `PHOTOS_APPROVED_RELEASE` con `v0.3.0:<árbol Git de 40 caracteres>`. El árbol vincula la autorización con todos los archivos preparados. El permiso para cambiar esa variable debe quedar en quienes autorizan publicaciones.
6. Abre el pull request hacia `main` cuando se autorice. Tras superar el CI del PR, obtén autorización para integrar. Si la integración produciría un árbol distinto, revisa el contenido actualizado y renueva la preparación y la aprobación antes de integrar.

El estado **Versión preparada** y el SHA de preparación se registran en el seguimiento cuando existan. La anotación del SHA puede quedar para una actualización posterior si añadirla cambiara el árbol autorizado.

## Tag automático

El workflow de calidad ejecutado por un push a `main` comprueba primero el SHA integrado. El paso de lectura busca un cambio de la preparación respecto al primer padre y exige versión SemVer `X.Y.Z`, objetivo de fase o PATCH de su serie, coherencia entre manifiestos y lockfile, encabezado en el changelog y coincidencia con la autorización. El SHA puede cambiar al integrar, mientras el árbol permanezca idéntico. Integra la preparación como punta validada del push.

El único job con `contents: write` vuelve a comprobar el árbol con la aprobación, sin hacer checkout ni ejecutar scripts del repositorio. Usa un push de una única referencia de tag anotado al SHA que pasó el CI. Si la referencia ya existe, comprueba su destino. Si dos operaciones coinciden, Git permite crear la referencia una vez y el reintento comprueba qué SHA quedó. Un destino distinto detiene el job y requiere revisión del responsable.

Protege `main` con revisiones de PR y CI obligatorio. Revisa cambios del workflow como código privilegiado antes de integrarlos y limita la administración de la variable en GitHub. Si la política del repositorio impide el permiso de escritura o la creación legítima de tags por GitHub Actions, el job fallará y registrará el motivo. El [CI](../.github/workflows/ci.yml) y las [pruebas locales](../scripts/release-candidate.test.mjs) documentan la implementación.

## Release manual y cierre

Con el estado **Tag creado**, el informe mostrará **VERSIÓN LISTA PARA PUBLICAR** junto con la fase aprobada, la versión, el SHA, el resultado del CI, el tag, un título sugerido y las notas del changelog. El usuario elige ese tag en [GitHub Releases](https://github.com/julidiossa20/photos/releases/new) y publica la Release. Antes de `v1.0.0`, se marca como pre-release. La versión `v1.0.0` se publica como estable tras aprobar los criterios de la fase 10.

Después de confirmar la publicación en GitHub, registra la Release y el SHA, marca la casilla de la fase, retira la autorización consumida y sincroniza `develop` con `main` cuando se autorice. Los tags publicados son permanentes. El despliegue tiene su propia autorización y seguimiento.
