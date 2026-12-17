# Desarrollo

Para editar desde un clon, usa [`npm run dev`](../README.md#1-desarrollo-con-recarga). Vite se ejecuta en el portátil y Docker arranca PostgreSQL, la API y el procesamiento multimedia en el proyecto `photos-local`.

- Usa `PascalCase` para componentes y tipos y `camelCase` para funciones. Mantén módulos pequeños por responsabilidad y valida los contratos de entrada en el límite HTTP.
- Añade contratos en `packages/shared` cuando ambas aplicaciones los utilicen. Tras editar paquetes compartidos, ejecuta `npm run build:packages` o reinicia el proceso de desarrollo. Los proyectos TypeScript comparten `tsconfig.base.json`.
- Elige dependencias por uso demostrado, mantenimiento, seguridad, licencia y coste. `npm install -w @photos/api <paquete>` modifica la API y conserva el lockfile común. Usa `npm ci` para builds repetibles y revisa `npm audit` sin aplicar actualizaciones mayores automáticas.
- Usa pruebas de unidad para el cliente, React Testing Library para rutas y formularios, Supertest para HTTP y PostgreSQL dedicado para sesiones. El perfil Compose `test` trae su propio PostgreSQL. La ejecución local sin `TEST_DATABASE_URL` omite las pruebas que requieren la base.
- Antes de entregar, ejecuta formato, tipos, lint, pruebas y compilación. Vite usa 5173 y reenvía las peticiones a la API por el puerto local 8081. La [tabla de entornos](../README.md#qué-abrir-en-el-portátil) indica dónde abrir la aplicación.

Biome aplica lint y formato desde la raíz. El comando de lint revisa el informe JSON de Biome y falla también ante diagnósticos informativos. Usa `npm run lint` para revisar el código, `npm run format` para formatearlo y `npm run format:check` para comprobar el formato. Las reglas de hooks son errores. TypeScript comprueba los tipos por separado con `npm run typecheck`.

Las dependencias auxiliares conectan el stack autorizado. Se usan `pg` y `reflect-metadata` con TypeORM, `cookie-parser` y `cors` con Express, `proxy-addr` para proxies por IP/CIDR, `swagger-ui-express` para OpenAPI, `tsx` para ejecutar TS localmente, y jsdom para pruebas de DOM. El stack también utiliza tipos y el plugin React de Vite. `@capacitor/app` gestiona el botón Atrás.

El lockfile fuerza `tar` 8.0.2 o posterior para corregir los avisos del extractor transitivo del CLI de Capacitor. El CLI 8.6.3 declara tar 7. El override afecta a la herramienta de desarrollo y la sincronización Android se comprobó con la versión instalada. Revisa si sigue siendo necesario al actualizar Capacitor.

## Calidad automática

Ejecuta `npm ci` y `npm run hooks:install` una vez por clon. El instalador configura Git en el repositorio y conserva las configuraciones personalizadas de hooks. En Windows se ejecuta con el shell de Git. Puedes probarlo sin crear un commit con `sh .githooks/pre-commit` desde la raíz.

El hook ejecuta formato, lint, TypeScript y pruebas rápidas sobre una copia aislada de todo el índice. Instala las dependencias de esa copia con `npm ci` y reutiliza la caché de descargas de npm. La instalación sigue ejecutándose en cada copia del índice para conservar la resolución exacta del lockfile. Las ediciones sin preparar y los archivos sin seguimiento quedan fuera. Si falla una comprobación, corrige el archivo, prepara la corrección y vuelve a intentar el commit.

Si Windows impide iniciar `biome.exe`, el hook hace formato y lint con la distribución oficial de Biome para WebAssembly, ejecutada por Node sobre la misma copia del índice. Usa la versión fijada de Biome y la configuración del repositorio. TypeScript y las pruebas rápidas también corren en Node. El hook funciona con Docker Desktop cerrado.

Consulta `git config --show-origin --get core.hooksPath` para comprobar dónde busca Git el hook. En Git for Windows, abre Git Bash para ejecutar `sh .githooks/pre-commit` y revisar la primera comprobación que falla. El cliente gráfico necesita Node y npm en su entorno. Los clientes que omiten hooks, y `git commit --no-verify`, pueden saltarse este control local. La integración con PostgreSQL, la compilación completa y Chromium se verifican por separado.

Para comprobar la integración del cliente gráfico, abre un repositorio temporal preparado con Photos. Usa el cliente habitual para intentar guardar un cambio preparado con un error de formato y comprueba que muestra el diagnóstico y que el commit queda bloqueado. Corrige el cambio, vuelve a prepararlo y comprueba que el cliente ejecuta las cuatro comprobaciones. La [evidencia previa](evolution/consolidation-00-11.md#lugares-y-calidad-posterior-a-4ecfe6d) cubre el hook desde Git for Windows.

Vitest establece el entorno de `act` para jsdom y falla cuando aparecen avisos inesperados de React. Espera las promesas que actualizan la interfaz y usa claves de dominio estables en elementos hermanos.

## Convenciones de interfaz web

Usa `Tabs` para paneles con navegación de teclado y `Dialog` para confirmaciones y vistas previas. En las cuadrículas de moderación, la miniatura abre el derivado y el control de selección permanece independiente. Las cargas del visor se vinculan al identificador del archivo y se cancelan al cambiarlo. Conserva los indicadores de error y los nombres accesibles de cada acción.

GitHub Actions ejecuta instalación reproducible, formato, lint, tipos, pruebas y compilación en los pushes a `main` y en pull requests. Arranca un PostgreSQL efímero con la base `photos_test`. La integración falla en CI si falta `TEST_DATABASE_URL`. Para ejecutar la misma suite en local usa `docker compose --profile test run -T --build --rm tools`.

La prueba de rotación genera un MP4 sintético con FFmpeg y escribe su matriz de presentación con ExifTool. Para ejecutarla de forma aislada, usa el script `npm test`, que compila los paquetes compartidos antes de iniciar Vitest. Esta prueba solo usa los extractores y puede ejecutarse sin PostgreSQL.

```sh
docker compose --profile test run -T --no-deps --build --rm tools npm test -- apps/api/tests/metadata.integration.test.ts
```
