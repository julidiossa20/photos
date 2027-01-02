# Android

Guía técnica de la aplicación Android de Photos: arquitectura, identidad de cada despliegue, compilación, firma, publicación, recuperación y diagnóstico. La [guía de usuario](user-guide/android.md) explica la instalación y el uso diario. Las decisiones están en el [ADR 036](adr/036-android-app-unificada.md) y el [ADR 037](adr/037-android-por-despliegue.md); el seguimiento, en la [ficha de la fase](evolution/phase-12-android.md).

## Arquitectura

- **Un monorepo y un proyecto Capacitor.** `apps/web/android` es el único proyecto Android. `npm run android:sync` compila los cuatro frontends en modo `android` y los fusiona en un único `webDir` (`apps/web/dist-android`).
- **Una app por despliegue.** Cada instalación de Photos (por ejemplo, «Photos», «Photos Pre» o «Familia») genera su propio APK desde su web con el botón **Generar y publicar APK**. Cada APK tiene su `applicationId`, su nombre, su clave de firma, su servidor y su `network_security_config`, así que varias apps de Photos conviven en el mismo teléfono con su sesión, caché, notificaciones, respaldo, cola de subidas y actualizaciones. Nada está codificado para un entorno, un nombre o un dominio.
- **Identidad permanente.** La identidad Android de un despliegue se crea una sola vez y no cambia al actualizar, mover o restaurar Photos ([Identidad de la instancia](#identidad-de-la-instancia)).
- **Mismos datos que la web.** La app usa la misma API que la web de su despliegue. Android nunca accede a PostgreSQL ni al almacenamiento del servidor.

| Ruta dentro de la app          | Frontend             |
| ------------------------------ | -------------------- |
| `https://localhost/`           | `apps/web` (Photos)  |
| `https://localhost/auth/`      | `apps/auth-web`      |
| `https://localhost/documents/` | `apps/documents-web` |
| `https://localhost/home/`      | `apps/home-web`      |

La WebView sirve los archivos desde el APK con el origen `https://localhost`. `MainActivity` devuelve el `index.html` de cada módulo cuando una navegación no corresponde a un archivo, igual que Nginx en la web. Por eso el servidor acepta `https://localhost` en `ANDROID_ORIGINS` por omisión.

Las funciones del sistema pasan por plugins Capacitor propios escritos en Java, sin Kotlin ni dependencias externas salvo AndroidX WorkManager y Biometric:

| Plugin                | Responsabilidad                                                                                                |
| --------------------- | -------------------------------------------------------------------------------------------------------------- |
| `SecureSession`       | Servidor configurado, refresh token cifrado con Android Keystore, renovación única y bloqueo biométrico local. |
| `PhotosDevice`        | Versión instalada, estado de la red, diagnóstico de conexión con el servidor y uso de almacenamiento.          |
| `PhotosFiles`         | Selector de fotos, documentos, cámara, PDF de páginas escaneadas, archivos compartidos, descargas y abrir.     |
| `PhotosTransfer`      | Cola persistente de subidas con WorkManager y cargas reanudables, también con el contexto de un recibo.        |
| `PhotosBackup`        | Respaldo automático de carpetas de la galería a través de la misma cola.                                       |
| `PhotosNotifications` | Canales por categoría y recordatorios locales sincronizados con el servidor en segundo plano.                  |
| `PhotosUpdate`        | Descarga, verificación y apertura del instalador del sistema para una versión nueva.                           |

El paquete `@photos/native` (`packages/native`) expone esos plugins en TypeScript con errores normalizados (`cancelled`, `permission_denied`, `unavailable`, `not_found`, `invalid`, `network`, `tls`, `dns`, `unreachable`, `auth`, `server`, `integrity`, `storage_full`) y paneles React reutilizables (respaldo, transferencias, notificaciones, almacenamiento). En un navegador los adaptadores responden `unavailable` y cada frontend conserva su comportamiento web. Los archivos nunca cruzan el puente en base64: se pasan URI `content://` y el código nativo los lee por streaming.

### Reutilización

- La interfaz es la misma que en la web. Lo específico de Android se limita a `@photos/native`, a la pantalla **Configuración** del dispositivo en Authentication y a los puntos de entrada de subida, descarga y escaneo de cada frontend.
- La sesión sigue el modelo web: access token en memoria y refresh token cifrado en el dispositivo. La WebView y los trabajos en segundo plano renuevan el token con la misma llamada nativa (`SecureSession.refresh`), protegida por un bloqueo de proceso.
- Las cargas usan el protocolo reanudable de la API (`/api/v1/uploads/sessions`), también disponible para la web.
- El asistente de compilación reutiliza la misma función de compilación y firma que `npm run android:release` (`scripts/lib/android-release.mjs`), y el servidor usa una única función de verificación y publicación para el botón, la publicación manual y la línea de comandos (`apps/api/src/modules/android/publish.ts`).

## Identidad de la instancia

Cada despliegue guarda en PostgreSQL (tabla `android_identity`, una sola fila) su identidad Android. Se crea la primera vez que un administrador abre **Configuración → Aplicación → Aplicación Android** (con el modo administrador activo) o empareja un equipo:

| Campo           | Regla                                                                                                                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `instanceId`    | UUID aleatorio. Identifica el despliegue ante el equipo de compilación.                                                                                                                                                        |
| `applicationId` | Adopta el de la versión ya publicada, si existe; si no, `ANDROID_APP_ID` cuando está definido (compatibilidad); si no, genera `dev.julidiossa.photos.i` + 8 caracteres aleatorios. Editable solo hasta la primera publicación. |
| `displayName`   | Nombre visible en el teléfono. «Photos» por omisión; se puede cambiar siempre sin cambiar la identidad.                                                                                                                        |
| Origen          | El primer origen `https://` de `WEB_ORIGINS`. Si cambia, el siguiente APK lo incorpora y los teléfonos actualizan conservando la identidad.                                                                                    |
| CA pública      | Opcional. Certificado público de la CA privada. Se rechaza cualquier PEM con `PRIVATE KEY`.                                                                                                                                    |
| `signerSha256`  | Vacío hasta la primera publicación; después queda fijado junto con el `applicationId` (`lockedAt`).                                                                                                                            |

> **Precaución.** No cambies el `applicationId` después de publicar: Android trataría el APK como otra aplicación y los teléfonos dejarían de recibir actualizaciones. Por eso la interfaz lo bloquea tras la primera publicación.

**Configuración → Aplicación → Aplicación Android → Configuración avanzada → Identidad de la aplicación** permite cambiar el nombre, el `applicationId` (antes de publicar), subir o quitar la CA pública, y **Exportar identidad** e **Importar identidad**. El JSON exportado no contiene claves, contraseñas ni tokens. Importar una identidad nunca crea otra nueva.

## De dónde sale cada dato

El botón no pide ningún valor: cada dato sale de una fuente fija.

| Dato del APK              | Fuente                                                                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `applicationId`, nombre   | Identidad de la instancia.                                                                                                                                   |
| Origen del servidor       | Identidad de la instancia (`WEB_ORIGINS`). El asistente comprueba que coincide con la dirección con la que se emparejó.                                      |
| CA privada                | CA pública de la identidad o, si no hay, la que el equipo guardó al emparejar (`--ca`) o la de `npm run android:config` cuando el origen coincide.           |
| Rama y revisión           | `APP_BRANCH` y `APP_REVISION` del despliegue, que Private Server rellena con la revisión realmente desplegada ([Revisión desplegada](#revisión-desplegada)). |
| `versionName`             | Campo `version` de `apps/web/package.json` en esa revisión.                                                                                                  |
| `versionCode`             | Lo asigna el servidor al reclamar el trabajo: el mayor entre el publicado y el último asignado, más uno. Siempre crece.                                      |
| Novedades                 | Sección `## X.Y.Z` de `apps/web/android/release-notes.md` en esa revisión (opcional).                                                                        |
| Clave de firma            | `~/.photos-android/keystores/<applicationId>.p12` del equipo de compilación, elegida por `applicationId`, nunca por una ruta recibida.                       |
| Firmante esperado         | `signerSha256` de la identidad o la lista `ANDROID_SIGNER_SHA256` del despliegue.                                                                            |
| `minSupportedVersionCode` | `ANDROID_MIN_SUPPORTED_VERSION_CODE` en el equipo de compilación; `1` por omisión.                                                                           |
| Repositorio               | Fijo en el equipo de compilación (`julidiossa20/photos`). El servidor nunca lo indica.                                                                       |

### Variables de compilación y de despliegue

Son dos grupos separados. Las de compilación viven solo en el equipo de compilación; las de despliegue, en el archivo de entorno de Photos. **Ninguna clave ni contraseña de firma va al servidor.**

Variables de compilación. Normalmente no hace falta definir ninguna: el asistente recibe los datos de la identidad y los scripts completan el resto en este orden (una variable vacía cuenta como no definida): entorno, `.env.android.local` en la raíz (fuera de Git), `~/.photos-android/config.json` (lo escribe `npm run android:config`) y valores por omisión.

| Variable                                                                                                                            | Uso                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ANDROID_SIGNING_DIR`                                                                                                               | Carpeta de firma y del asistente. Por omisión `~/.photos-android` (en Windows, `%USERPROFILE%\.photos-android`).                                                 |
| `ANDROID_ACCEPT_SDK_LICENSES`                                                                                                       | `yes` equivale a `--accept-sdk-licenses`: aceptas la licencia del Android SDK.                                                                                   |
| `GITHUB_TOKEN`                                                                                                                      | Opcional, de solo lectura. Evita el límite de la API pública de GitHub.                                                                                          |
| `ANDROID_MIN_SUPPORTED_VERSION_CODE`                                                                                                | `versionCode` mínimo que sigue funcionando con el servidor. Por omisión `1`.                                                                                     |
| `ANDROID_API_ORIGIN`, `ANDROID_TRUSTED_CA_FILE`, `ANDROID_TRUSTED_DOMAINS`                                                          | Solo para `npm run android:release` manual o CI: origen `https://` sin ruta (`VITE_ANDROID_API_ORIGIN` es el nombre antiguo), CA privada y dominios adicionales. |
| `ANDROID_APP_ID`, `ANDROID_APP_NAME`                                                                                                | Solo para compilaciones manuales o CI. El botón usa la identidad. El paquete Java `dev.photos.starter` no cambia nunca.                                          |
| `ANDROID_VERSION_CODE`, `ANDROID_GIT_REVISION`                                                                                      | Solo para compilaciones manuales: fijan el `versionCode` y la revisión que muestra **Acerca de**.                                                                |
| `ANDROID_KEYSTORE_FILE`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `ANDROID_KEYSTORE_SIGNER_SHA256` | Solo en CI. En local se usa la clave de la identidad.                                                                                                            |

Variables de despliegue (detalle en [Despliegue](deployment.md#aplicación-android)):

| Variable                     | Uso                                                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `ANDROID_ORIGINS`            | Orígenes de la WebView. Vacío equivale a `https://localhost`; `none` desactiva el acceso desde la app.                    |
| `ANDROID_RELEASES_DIR`       | Fijado por `docker-compose.prod.yml` al volumen `android-releases`.                                                       |
| `ANDROID_PUBLIC_DOWNLOAD`    | `true` permite descargar el APK sin sesión. `false` por omisión.                                                          |
| `ANDROID_SIGNER_SHA256`      | Opcional. Huellas de firmante admitidas, separadas por comas. Si falta, la primera publicación fija el firmante.          |
| `ANDROID_APP_ID`             | Opcional y solo por compatibilidad: el `applicationId` que adopta una identidad nueva. No cambia una identidad ya creada. |
| `APP_REVISION`, `APP_BRANCH` | Los rellena Compose con `PRIVATE_SERVER_SOURCE_COMMIT` y `PRIVATE_SERVER_SOURCE_REFERENCE`. No se escriben a mano.        |

## Puesta en marcha

Se hace una sola vez por despliegue, en un ordenador de confianza (Windows o Linux) con Docker, Node 24, npm 11, Git y una copia de este repositorio con `npm ci`. No hace falta instalar el SDK de Android: se compila dentro de Docker. El servidor de Photos no compila ni firma nada.

### Emparejar el equipo de compilación

1. En Photos, abre **Configuración → Aplicación → Aplicación Android → Configuración avanzada → Equipo de compilación** y pulsa **Crear código de emparejamiento**. El código caduca a los 10 minutos y sirve una sola vez.
2. En el ordenador, dentro de la copia del repositorio:

   ```sh
   npm run android:builder -- pair https://photos.example.com ABCD-EFGH --name "Portátil"
   ```

   Si el servidor usa una CA privada, añade `--ca ruta/ca.pem`; si no, se reutiliza la de `npm run android:config` cuando el origen coincide.
3. Repite con cada despliegue: un mismo equipo atiende varios. Cada uno queda fijado a su `instanceId` y su `applicationId` la primera vez (TOFU); si un servidor pidiera después otro `applicationId`, el trabajo se rechaza en lugar de firmar con otra clave.

La configuración queda en `~/.photos-android/builder.json`, legible solo por tu usuario. El token del equipo es aleatorio, el servidor solo guarda su hash y solo vale para `/api/v1/android/builder/runner/*`: no es una sesión de usuario. Se revoca con **Desconectar equipo** en la web o con `npm run android:builder -- unpair https://photos.example.com`.

### Firma

Android solo actualiza una app si el APK nuevo tiene el mismo `applicationId` y la misma firma. Cada identidad tiene su propia clave en `~/.photos-android/keystores/<applicationId>.p12` (PKCS12, alias `photos`) con su contraseña aleatoria en `<applicationId>.env`. Las compilaciones de depuración nunca acceden a ellas.

- **Creación.** La primera compilación de una identidad que nunca ha publicado crea la clave si no existe y avisa «Firma creada — haz una copia de recuperación». También puedes crearla antes con `npm run android:signing -- init --app-id <applicationId>` (usa el `keytool` de un JDK 21 o, con `--docker`, la imagen `eclipse-temurin:21-jdk-jammy`). Nunca se sobrescribe una clave existente.
- **Copia de recuperación.** Haz la copia cifrada en cuanto exista la clave y guárdala fuera del equipo y del repositorio (por ejemplo, en un USB cifrado guardado aparte), con su frase de paso (16 caracteres o más) en un gestor de contraseñas:

  ```sh
  npm run android:signing -- backup --output /media/usb/photos-signing.backup
  ```

  Sin `--app-id` incluye todas las identidades. `npm run android:signing -- status` lista las identidades y sus huellas.
- **Restauración.** `npm run android:signing -- restore --input /media/usb/photos-signing.backup` añade solo las identidades que faltan y nunca sobrescribe una clave.
- **Almacén de la versión anterior.** Si tenías `~/.photos-android/photos-release.p12`, asígnalo a su identidad: `npm run android:signing -- adopt --app-id dev.julidiossa.photos --keystore ~/.photos-android/photos-release.p12`.

> **Precaución.** Si se pierde la clave de una identidad que ya publicó, esa app no puede actualizarse nunca más: habría que desinstalarla e instalar otra en todos los teléfonos. Guarda la copia de recuperación, comprueba una vez al año que se restaura y no subas nunca una clave a Git, al servidor de Photos, a imágenes Docker ni a artefactos de CI. Los scripts nunca muestran las contraseñas.

### Certificados

La compilación genera `network_security_config`: el `base-config` confía solo en las CA del sistema y prohíbe el tráfico sin cifrar. La CA privada se confía únicamente dentro de un `domain-config` para el host del servidor (y los dominios de `ANDROID_TRUSTED_DOMAINS`, si se usan). No se confía en CA instaladas por el usuario y la versión firmada no tiene excepciones de depuración. Solo se admite el certificado **público** de la CA: se rechazan archivos con claves privadas, certificados que no son CA o caducados.

Para el botón basta con subir la CA pública en **Identidad de la aplicación** o indicarla al emparejar. Para compilaciones manuales, configúrala en el equipo:

1. Descarga el certificado público de la CA desde Private Server: **Dominios → Descargar** (`private-server-domains.crt`), o en el servidor con `sudo cat /etc/private-server/domains/authority.crt > private-server-domains.crt`.
2. Comprueba su huella con la del panel: `openssl x509 -in private-server-domains.crt -noout -fingerprint -sha256`.
3. Guárdala: `npm run android:config -- set --origin https://photos.example.org --ca private-server-domains.crt` (o `--env-file .env.prod` para tomar el origen de `WEB_ORIGINS`). `--server-cert servidor.crt` comprueba sin conexión que el certificado del servidor encadena con la CA y cubre el host; `--remove-ca` la quita.
4. Revisa el resultado con `npm run android:config -- check`; avisa si la CA caduca en menos de 90 días. `export` e `import` copian esta configuración pública a otro equipo.

Renovación:

- Renovar el certificado del servidor con la misma CA no requiere un APK nuevo.
- Si cambia la CA, guarda en la identidad un PEM con la anterior y la nueva concatenadas y publica ese APK **antes** de cambiar el servidor. Cuando todos los teléfonos lo tengan, cambia el servidor y, más adelante, publica otro APK solo con la CA nueva. Un teléfono que no conoce la CA del servidor no puede descargar la actualización desde Photos: habría que instalar el APK nuevo a mano.

### Dejarlo como servicio de usuario

No hace falta instalar nada: basta con arrancar `run` al iniciar sesión en el ordenador.

```sh
npm run android:builder -- run --accept-sdk-licenses    # espera trabajos; Ctrl+C para detener
npm run android:builder -- once --accept-sdk-licenses   # atiende lo pendiente y termina
npm run android:builder -- status                       # despliegues emparejados y su estado
```

- **Windows** (Programador de tareas, sin privilegios):

  ```powershell
  schtasks /Create /SC ONLOGON /TN "Photos equipo de compilación" /TR "cmd /c cd /d C:\ruta\photos && npm run android:builder -- run --accept-sdk-licenses >> %USERPROFILE%\.photos-android\builder.log 2>&1"
  ```

- **Linux** (`systemd --user`), en `~/.config/systemd/user/photos-builder.service`:

  ```ini
  [Unit]
  Description=Photos: equipo de compilación Android

  [Service]
  WorkingDirectory=%h/photos
  ExecStart=/usr/bin/env npm run android:builder -- run --accept-sdk-licenses
  Restart=on-failure
  RestartSec=60

  [Install]
  WantedBy=default.target
  ```

  Actívalo con `systemctl --user enable --now photos-builder` y consulta el registro con `journalctl --user -u photos-builder`.

## Generar y publicar APK

El botón **Generar y publicar APK** de **Configuración → Aplicación → Aplicación Android** (con el modo administrador activo) crea un trabajo en el servidor. El equipo de compilación lo recoge con conexiones salientes (modelo _pull_): el servidor nunca se conecta al equipo ni le envía órdenes, rutas ni repositorios, solo datos (identidad, origen, CA pública, rama, revisión y `versionCode`). El asistente solo ejecuta su proceso fijo.

- Solo hay un trabajo activo por despliegue. Si el equipo está apagado, el trabajo espera con el estado «Esperando al equipo de compilación» y se puede cancelar.
- Un equipo con varios despliegues compila de uno en uno; los demás siguen viéndolo conectado porque mantiene sus latidos sin reclamar trabajo.
- Un trabajo sin latidos durante 15 minutos se da por fallido.

| Etapa                            | Qué hace                                                                                                                                                                                                                                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Configuración del despliegue  | Lee la configuración del trabajo, comprueba que el origen es `https://` y coincide con el emparejado, y que el `applicationId` es el fijado. Prepara la firma (crea la clave solo si la identidad nunca ha publicado; si falta o no coincide con el firmante esperado, se detiene y pide restaurarla). |
| 2. Preparación del código fuente | Comprueba en GitHub que la revisión pertenece a la rama y que `ci.yml` terminó bien, y la descarga en una copia temporal bajo `~/.photos-android/builder/`. Tu copia del repositorio no se toca.                                                                                                       |
| 3. Compilación web               | Compila los cuatro frontends en modo Android dentro de Docker.                                                                                                                                                                                                                                         |
| 4. Sincronización de Capacitor   | Copia la web al proyecto Android con el origen, el nombre y la CA de la identidad.                                                                                                                                                                                                                     |
| 5. Compilando APK con Gradle     | Compila el APK con el `applicationId` y el `versionCode` asignados.                                                                                                                                                                                                                                    |
| 6. Firma y validación            | Firma con la clave de la identidad (secreto BuildKit) y comprueba con `apksigner` y `aapt2` firma, paquete, versión, nombre, firmante y que no sea depurable.                                                                                                                                          |
| 7. Transferencia al servidor     | Sube el APK y su manifiesto con progreso en bytes.                                                                                                                                                                                                                                                     |
| 8. Publicación de versión        | El servidor vuelve a verificar el APK ([Verificación en el servidor](#verificación-en-el-servidor)) y lo publica de forma atómica.                                                                                                                                                                     |

El panel muestra las etapas con su estado, «N de 8 completadas», el tiempo transcurrido y una barra con porcentaje solo cuando es medible (subida y, si se puede leer, Gradle); si no, la barra es indeterminada. **Cancelar** detiene la compilación en el equipo y limpia sus temporales. **Consultar registros** muestra el final del registro (hasta 64 KB) con los secretos y tokens redactados. **Reintentar** crea un trabajo nuevo.

> **Si algo falla, no se publica nada.** Cualquier error en cualquier etapa deja servida la versión publicada anterior: los teléfonos no ven ningún cambio. El mensaje de error indica la etapa y qué hacer.

### Revisión desplegada

Private Server entrega a cada despliegue el commit aprobado y su rama (`PRIVATE_SERVER_SOURCE_COMMIT` y `PRIVATE_SERVER_SOURCE_REFERENCE`), y `docker-compose.prod.yml` los pasa a la API como `APP_REVISION` y `APP_BRANCH`. Así el APK corresponde exactamente a la web desplegada. Si el despliegue no conoce su revisión (ambos vacíos, por ejemplo con una versión anterior de Private Server o fuera de él), el panel avisa «No se conoce la revisión desplegada» y el asistente compila el último commit de la rama (o de la rama por defecto) con CI superado, y lo anota en el registro.

### Versionado

`versionName` es el campo `version` de `apps/web/package.json` en la revisión compilada. El `versionCode` lo asigna el servidor y siempre crece, así que no hace falta subir la versión para publicar: dos publicaciones de la misma `X.Y.Z` tienen `versionCode` distintos. Subir la versión sigue siendo recomendable para que las personas reconozcan las novedades.

Las novedades se escriben en `apps/web/android/release-notes.md`, en una sección `## X.Y.Z` con una novedad por línea. Son opcionales.

`minSupportedVersionCode` indica la última versión que sigue funcionando con el servidor: súbelo solo cuando un cambio rompa la compatibilidad, y la app pedirá actualizar a quien tenga una versión anterior. Si una llamada responde `426 Upgrade Required`, la app también pide actualizar; la API todavía no emite ese código.

## Verificación en el servidor

El servidor no confía en el manifiesto del cliente: recalcula todo a partir del APK con un lector ZIP/AXML y un verificador de firmas v2/v3 en Node (`apps/api/src/lib/apk`), sin herramientas externas. Antes de publicar comprueba:

| Comprobación            | Regla                                                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| Archivo y tamaño        | ZIP y `AndroidManifest.xml` legibles; como mucho 200 MiB.                                                   |
| Firma y certificado     | Firma APK v2 o v3 válida y contenido íntegro; se rechaza el certificado de depuración (`CN=Android Debug`). |
| Firmante                | El de la identidad (fijado en la primera publicación) o uno de `ANDROID_SIGNER_SHA256`.                     |
| Identificador de la app | Igual al `applicationId` de la identidad, no al de una variable.                                            |
| Compilación release     | Sin `debuggable` ni marca de pruebas.                                                                       |
| Versión                 | Mayor que la publicada y, si viene del botón, igual a la asignada al trabajo.                               |
| Android mínimo          | El nivel de API declarado coincide con el del APK.                                                          |
| Versión mínima admitida | `minSupportedVersionCode` no supera la versión nueva.                                                       |
| Manifiesto              | Los datos declarados coinciden con los leídos del APK. Sin manifiesto se usan los del APK (aviso).          |

La misma función (`verifyAndPublishRelease`) atiende el botón, la **Publicación manual de emergencia** y la línea de comandos. Si una comprobación falla, responde `422 ANDROID_APK_REJECTED` con el motivo de cada una y la versión publicada no cambia.

### Publicación manual

Para emergencias, compila y firma en el equipo:

```sh
npm run android:release -- --accept-sdk-licenses --app-id <applicationId> --name "Fotos casa" --origin https://fotos.casa.example
```

El resultado queda en `android-artifacts/release/<applicationId>/<versionCode>/` (otra carpeta con `--out`): `photos-X.Y.Z-<versionCode>.apk`, su `.release.json` (manifiesto), su `.apk.sha256` y `release-notes.md`. La compilación exige un árbol de Git limpio salvo con `--allow-dirty`. Publica el APK y su manifiesto desde **Configuración avanzada → Publicación manual de emergencia** o desde el servidor con el comando de [Despliegue](deployment.md#aplicación-android). Usa el `applicationId` de la identidad y un `versionCode` mayor que el publicado (`--version-code`).

## Almacenamiento de versiones

Los APK publicados se guardan en el volumen dedicado `android-releases` (`/var/lib/photos/android-releases`), en el disco interno y fuera de `media`:

- `index.json` con la versión actual y la anterior, un `<versionCode>.apk` por versión y `.staging/` para las subidas en curso.
- Cada subida se verifica en `.staging/`, se sincroniza y se renombra; el índice se sustituye al final. Un fallo a mitad deja servida la versión anterior.
- Se conservan la actual y la anterior mientras juntas no superen 300 MiB. **Historial de versiones → Borrar versión anterior** la retira antes. Los APK que ya no figuran en el índice y las subidas interrumpidas de más de 6 horas se borran solos; `cli.js cleanup` lo hace a mano.
- El volumen no forma parte de las copias: tras perderlo, se vuelve a pulsar **Generar y publicar APK**. La identidad sí está en PostgreSQL.

La API sirve el manifiesto en `GET /api/v1/android/release` y el APK en `GET /api/v1/android/release/apk`, con `ETag` y rangos. `ANDROID_PUBLIC_DOWNLOAD=true` permite ambos sin sesión.

## Instalación y actualización

- **Instalar.** Abre Photos en el navegador del teléfono, entra y elige **Descargar aplicación Android** en el menú del avatar. La administración también ofrece **Descargar APK** e **Instalar desde QR**. Con `ANDROID_PUBLIC_DOWNLOAD=true`, la tarjeta aparece en la pantalla de inicio de sesión.
- **Conexión.** Un APK generado para un despliegue lleva su origen incorporado: se conecta solo, no muestra **Conecta con tu servidor** y no permite cambiar de servidor. Los APK de depuración siguen preguntando.
- **Detección de actualizaciones.** La app consulta el manifiesto al abrirse (como mucho una vez al día, salvo que la actualización sea obligatoria) y desde **Configuración → Aplicación → Actualizaciones**. Si el `versionCode` publicado es mayor, muestra **Nueva versión disponible**.
- **Actualizar.** Antes de abrir el instalador del sistema, la app comprueba tamaño, SHA-256, que el `applicationId` del manifiesto es el de la propia app (nunca instala la app de otro despliegue), que el `versionCode` sea mayor y que el firmante coincida con el instalado. No instala en silencio y borra el APK descargado al terminar.

### Migrar desde el APK de prueba o desde `dev.julidiossa.photos`

Los APK de prueba usaban `dev.photos.starter` y otra firma. Una identidad con otro `applicationId` se instala junto a la antigua como otra aplicación y no hereda su sesión ni su cola. Si ya publicaste `dev.julidiossa.photos`, la identidad lo adopta y los teléfonos siguen actualizando con la clave adoptada. Para pasar de una app a otra:

1. Abre la app antigua y espera a que no queden cargas pendientes.
2. Instala la nueva, inicia sesión y comprueba que ves tus fotos.
3. Desinstala la antigua.

## Recuperación y cambio de servidor

Al mover Photos a otro equipo (por ejemplo, un mini-PC), la app de los teléfonos sigue actualizándose si se conservan **la identidad** y **la clave de firma**:

1. Restaura Photos con su copia coordinada (PostgreSQL incluye la identidad) o, si partes de una base nueva, abre **Identidad de la aplicación → Importar identidad** con el JSON exportado **antes** de publicar.
2. Conserva el mismo dominio o publica un APK con el nuevo origen desde el servidor antiguo antes de apagarlo.
3. Empareja el equipo de compilación con la nueva instalación (el token anterior no sirve).
4. Si cambias también de ordenador de compilación, restaura la firma con `npm run android:signing -- restore`.
5. Pulsa **Generar y publicar APK**. El volumen `android-releases` no hace falta copiarlo.

> **Precaución.** Nunca generes una identidad o una clave nuevas para «arreglar» una recuperación: los teléfonos dejarían de actualizar. Si la publicación falla con «Restaura la firma de …», restaura la copia de recuperación.

## Otras funciones

### Vídeo con enlaces firmados

La WebView no puede añadir la sesión (Bearer) a `<video>`. Por eso, en web y en Android, el reproductor pide un enlace firmado (`GET /api/v1/media/{id}/derivatives/video/link`, y los equivalentes de aportaciones y retiradas de la biblioteca familiar) y reproduce `…/video/stream?token=…` directamente desde el servidor, con rangos HTTP: empieza enseguida, permite saltar y no carga el vídeo entero en memoria.

- El token es un HMAC con una clave derivada de `JWT_SECRET` (sin variables nuevas), vale para un solo recurso y variante, para el usuario y la sesión que lo pidieron y para el cliente (`web` o `android`), y caduca a los 10 minutos.
- Cada petición vuelve a validar la sesión y el contexto familiar: cerrar sesión o revocarla corta el acceso. Las respuestas llevan `Cache-Control: private, no-store`.
- Si el enlace caduca durante la reproducción, el reproductor pide otro y sigue por donde iba; si no puede, muestra **Reintentar vídeo**.

### Recordatorios sincronizados

Son locales: no hay notificaciones push ni servicios de Google. Un trabajo periódico de WorkManager (cada 6 horas, con red) consulta `GET /api/v1/home/reminders`, que devuelve los avisos de facturas, pagos de deudas, eventos del calendario y documentos que caducan de los próximos 62 días, con un identificador estable por registro y una `version` del conjunto. El teléfono programa, sustituye o cancela cada aviso según ese identificador, así que un pago hecho desde el ordenador retira el aviso en la siguiente sincronización y no hay avisos duplicados aunque también se abra Hogar. **Sincronizar ahora** en **Configuración → Preferencias → Notificaciones** fuerza una pasada. Los fallos transitorios se reintentan con espera exponencial.

Los avisos usan alarmas inexactas, cada categoría tiene su canal y la pantalla de bloqueo muestra una versión genérica, sin importes ni nombres. Al cerrar sesión o cambiar de servidor se borran los avisos programados.

### Recibos vinculados

**Adjuntar recibo** en una factura o un movimiento de Hogar sube el archivo por la cola nativa con el contexto del registro (`link_kind`, `link_id` en la sesión de carga). Al terminar, el servidor crea el documento en Documents y lo vincula sin pasar por la bandeja de entrada (`PUT /api/v1/home/bills/{id}/document` y `PUT /api/v1/home/movements/{id}/document`). Si el vínculo no se puede hacer todavía (documento pendiente de aprobación, registro borrado, sin acceso), queda en `home.receipt_links` y Hogar lo muestra en **Recibos por vincular** con **Reintentar vínculo** y **Descartar** (`/api/v1/home/receipt-links`). Repetir la subida no crea copias.

## Permisos

| Permiso                                               | Motivo                                                                                             |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `INTERNET`, `ACCESS_NETWORK_STATE`                    | Comunicarse con el servidor y esperar a la red adecuada.                                           |
| `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO` (Android 13+) | Respaldo automático. Solo se piden al activarlo.                                                   |
| `READ_MEDIA_VISUAL_USER_SELECTED` (Android 14+)       | Permite el acceso parcial: el respaldo usa solo lo que la persona eligió.                          |
| `READ_EXTERNAL_STORAGE` (hasta Android 12)            | Equivalente del respaldo en versiones anteriores.                                                  |
| `ACCESS_MEDIA_LOCATION` (Android 10+)                 | Subir las fotos con su ubicación GPS. Se pide junto con el permiso del respaldo.                   |
| `POST_NOTIFICATIONS` (Android 13+)                    | Progreso de subidas y recordatorios. Se pide en **Configuración → Preferencias → Notificaciones**. |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC`  | Notificación visible mientras dura una transferencia larga.                                        |
| `RECEIVE_BOOT_COMPLETED`                              | Reprogramar recordatorios y trabajos tras reiniciar.                                               |
| `USE_BIOMETRIC`                                       | Bloqueo local opcional con huella, rostro o credencial del dispositivo.                            |
| `REQUEST_INSTALL_PACKAGES`                            | Abrir el instalador del sistema con una actualización descargada. Android pide permiso.            |

Los permisos y `authorities` propios (por ejemplo, el `FileProvider`) usan `${applicationId}`, así que varias apps de Photos se instalan a la vez sin conflictos. El selector de fotos, el selector de documentos y la cámara se usan mediante intents del sistema, así que la app no declara `CAMERA` ni permisos de escritura. Las descargas se guardan con MediaStore en `Download/Photos` desde Android 10; en Android 7–9 van a la carpeta `Download` propia de la app (`Android/data/<applicationId>/files/Download`), que Android borra al desinstalarla. Con `ACCESS_MEDIA_LOCATION` concedido, `LocalFiles.openSource` abre los elementos de MediaStore con `MediaStore.setRequireOriginal`, así que el tamaño, la copia a la bandeja de salida y la subida leen el mismo original; si el sistema lo rechaza, usa la copia normal. Cada sesión de subida recuerda qué variante envió y, si cambia al reanudar, empieza otra sesión.

## Respaldo y cargas

**Respaldo automático.** Desactivado por omisión. En **Configuración → Almacenamiento y sincronización → Respaldo automático** se eligen fotos, vídeos o ambos, solo Wi-Fi (o permitir datos móviles), solo cargando, si se incluyen los archivos anteriores y las carpetas. Sin carpetas seleccionadas se respaldan todas. Un trabajo periódico de WorkManager (cada 6 horas) y un disparador de cambios de MediaStore (entre 1 y 10 minutos tras una foto nueva) encolan los elementos nuevos en la cola de transferencias (`source: 'backup'`). La app recuerda por servidor qué elementos ya se subieron o rechazó el servidor. Nunca borra archivos del teléfono.

**Cargas reanudables.**

- Las transferencias se guardan en WorkManager y sobreviven al cierre de la app y al reinicio del teléfono. Al volver la red, continúan solas.
- Cada archivo abre una sesión `POST /api/v1/uploads/sessions` y envía fragmentos con `Upload-Offset`. Si se corta la conexión, la app consulta el desplazamiento confirmado y sigue desde ahí. Si la sesión caduca (`expiresAt`), el archivo se vuelve a enviar desde el comienzo.
- Dos carriles para subidas manuales y uno para el respaldo, reintentos con espera exponencial y un máximo de 8 intentos. Si el archivo desaparece o se revoca su permiso, queda como fallido con `not_found`.
- La subida manual usa cualquier red por omisión; el respaldo respeta sus restricciones de Wi-Fi y carga. El servidor detecta duplicados (`duplicate`).

Límites reales de Android: WorkManager decide el momento exacto de cada trabajo; en reposo (Doze) Android retrasa el trabajo hasta las ventanas de mantenimiento; algunos fabricantes detienen procesos en segundo plano ([Don't kill my app](https://dontkillmyapp.com/)); Android 15 limita el tiempo total de los servicios `dataSync`, y una cola muy grande continúa en la siguiente ejecución.

## Conexión en casa y fuera de casa

Photos no gestiona VPN. En la red de casa el teléfono llega al servidor por Wi-Fi. Fuera de casa, usa la [aplicación oficial de WireGuard](https://play.google.com/store/apps/details?id=com.wireguard.android) con el perfil que proporcione quien administra el servidor. El nombre del servidor debe resolverse igual en ambas redes, para que coincida con el certificado. `PhotosDevice.getNetwork` informa si hay VPN activa y si la red es medida.

El refresh token se guarda por servidor. Al fijar el servidor por primera vez se borra el token heredado de las versiones de prueba (`refresh.v1`), así que cada persona inicia sesión una vez más. En un APK de depuración, cambiar de servidor pide confirmación porque cierra la sesión y descarta la cola y el estado del respaldo del servidor anterior.

## Compilación en CI

`.github/workflows/android.yml` tiene dos trabajos:

- **APK de depuración** (`build`): en cada pull request y en cada push a `develop` que toque `apps/`, `packages/`, `scripts/android*`, `package*.json` o el propio flujo. Ejecuta las pruebas de los scripts (`npx vitest run scripts/android`), sincroniza, ejecuta `android:test`, el lint de Android y `assembleDebug`, comprueba el contenido web del APK y lo guarda como artefacto durante 7 días. No usa secretos ni datos privados de ningún despliegue. El flujo `ci.yml` es el que el equipo de compilación exige en verde antes de compilar.
- **APK firmado** (`release`): desactivado por omisión; la vía recomendada es el botón. Solo se ejecuta si la variable del repositorio `ANDROID_CI_RELEASE` vale `true`, al lanzarlo a mano o con una etiqueta `android-vX.Y.Z`, y tras aprobarlo en el entorno `android-release`. En un repositorio público, cualquiera puede descargar su artefacto.

Para activarlo, crea el entorno `android-release` con revisor obligatorio y define la variable del repositorio `ANDROID_CI_RELEASE=true`; los secretos del entorno `ANDROID_KEYSTORE_BASE64` y `ANDROID_KEYSTORE_PASSWORD` (y `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` solo si difieren); y las variables `ANDROID_API_ORIGIN` (obligatoria), `ANDROID_APP_ID`, `ANDROID_APP_NAME`, `ANDROID_TRUSTED_CA_PEM`, `ANDROID_TRUSTED_DOMAINS`, `ANDROID_MIN_SUPPORTED_VERSION_CODE` y `ANDROID_KEYSTORE_SIGNER_SHA256`. Usa el `applicationId` y la clave de la identidad que quieras publicar:

```sh
base64 -w0 ~/.photos-android/keystores/<applicationId>.p12 | gh secret set ANDROID_KEYSTORE_BASE64 --env android-release
gh secret set ANDROID_KEYSTORE_PASSWORD --env android-release
gh variable set ANDROID_CI_RELEASE --body true
```

## Desarrollo local

Para depurar sin Docker:

- Node 24 y npm 11 (`npm ci` en la raíz).
- JDK 21 (`JAVA_HOME` en el entorno o en `.env.android.local`). El Gradle Wrapper requiere un JDK anterior a Java 25. [Configuración del JDK](https://developer.android.com/build/jdks?hl=es-419)
- Android SDK con la plataforma Android 16 (API 36), Build Tools 36.0.0 y Platform Tools. La app funciona desde Android 7.0 (API 24).
- Android Studio compatible con Capacitor 8 para depurar la WebView o usar el emulador. [Requisitos de Capacitor 8](https://capacitorjs.com/docs/v8/getting-started/environment-setup)

`apps/web/Dockerfile.android` compila sin instalar el SDK. El destino por omisión (`artifacts`) genera un APK de depuración y un AAB sin firmar; `release-artifacts` firma el APK con el almacén y sus contraseñas como secretos BuildKit, así no quedan en argumentos, registros ni capas. Revisa y acepta antes la [licencia del SDK](https://developer.android.com/studio#terms-and-conditions).

```sh
docker build --platform linux/amd64 -f apps/web/Dockerfile.android --build-arg ANDROID_ACCEPT_SDK_LICENSES=yes --build-arg ANDROID_API_ORIGIN=https://photos.example.invalid --output type=local,dest=./android-artifacts .
```

| Comando                        | Resultado                                                                                                                         |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `npm run android:builder`      | Asistente del equipo de compilación: `pair`, `run`, `once`, `status`, `unpair`.                                                   |
| `npm run android:signing`      | Firma por identidad: `init`, `status`, `backup`, `restore`, `adopt`.                                                              |
| `npm run android:config`       | Dominio y CA para compilaciones manuales: `show`, `set`, `check`, `export`, `import`.                                             |
| `npm run android:release`      | Compila y firma un APK dentro de Docker y prepara los archivos de publicación manual.                                             |
| `npm run android:web`          | Compila los cuatro frontends en modo Android y los fusiona en `apps/web/dist-android`.                                            |
| `npm run android:sync`         | Ejecuta `android:web` y después `cap sync android` en `apps/web`.                                                                 |
| `npm run android:open`         | Abre `apps/web/android` en Android Studio.                                                                                        |
| `npm run android:test`         | Pruebas unitarias JVM de los plugins (`testDebugUnitTest`). Ejecuta antes `android:sync`.                                         |
| `npm run android:apk`          | APK de depuración en `apps/web/android/app/build/outputs/apk/debug/app-debug.apk`.                                                |
| `npm run android:apk:release`  | APK firmado con el SDK local, sin Docker. Falla si no hay almacén y contraseña.                                                   |
| `npm run android:aab`          | Bundle en `app/build/outputs/bundle/release/`. Solo hace falta para una tienda.                                                   |
| `node scripts/android-env.mjs` | `show` resume la configuración sin secretos, `version` muestra la versión calculada y `prepare` genera `network_security_config`. |

Para depurar la WebView de un APK de depuración, conecta el teléfono por USB y abre `chrome://inspect` en Chrome. Los registros nativos se ven con `adb logcat`.

## Diagnóstico

| Síntoma                                    | Causa probable y solución                                                                                                                                                         |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| El botón está desactivado                  | No hay equipo emparejado. Empareja uno en **Configuración avanzada → Equipo de compilación**.                                                                                     |
| «Esperando al equipo de compilación»       | El ordenador está apagado o `run` no está en marcha. Arráncalo o cancela el trabajo.                                                                                              |
| Falla en «Configuración del despliegue»    | Origen distinto del emparejado, `applicationId` cambiado o firma ausente. Vuelve a emparejar si cambió el dominio; restaura la firma si la pide.                                  |
| Falla en «Preparación del código fuente»   | La revisión no está en la rama, su CI no terminó bien o GitHub limitó las consultas (define `GITHUB_TOKEN` de solo lectura).                                                      |
| Falla en Gradle o en la firma              | Consulta los registros. Comprueba que Docker funciona y que aceptaste la licencia del SDK.                                                                                        |
| `422 ANDROID_APK_REJECTED`                 | El servidor rechazó el APK: revisa la comprobación marcada ([Verificación en el servidor](#verificación-en-el-servidor)).                                                         |
| `dns` al conectar                          | El nombre no se resuelve en esta red. Conéctate al Wi-Fi de casa o activa WireGuard.                                                                                              |
| `tls` al conectar                          | El certificado no es válido para ese nombre o su CA no está en el APK. Revisa la CA pública de la identidad y publica otra versión.                                               |
| `unreachable` o `timeout`                  | El servidor no responde desde esta red. Comprueba Wi-Fi, WireGuard y el proxy.                                                                                                    |
| `http` o `api` en la comprobación          | `http`: la dirección no es la raíz de Photos; abre `https://servidor/api/v1/ready`. `api`: el servidor no acepta `https://localhost`; revisa que `ANDROID_ORIGINS` no sea `none`. |
| La sesión se cierra al abrir la app        | El refresh token caducó o fue revocado (`auth`). Vuelve a iniciar sesión.                                                                                                         |
| El respaldo o los recordatorios no avanzan | Revisa permisos, restricciones de Wi-Fi/carga y la optimización de batería del fabricante. WorkManager puede tardar.                                                              |
| La actualización falla con `integrity`     | El APK descargado no coincide con el manifiesto, tiene otra firma u otro `applicationId`.                                                                                         |
| «App no instalada» al instalar a mano      | Firma distinta o `versionCode` menor. Instala la versión publicada por el propio servidor.                                                                                        |
| `storage_full`                             | Libera espacio. **Limpiar caché** no toca originales, sesión ni cargas pendientes.                                                                                                |

## Límites conocidos

- **Ubicación de las fotos.** Si la persona rechaza el permiso de ubicación de fotos, Android 10+ quita las coordenadas GPS y esas fotos llegan sin ubicación.
- **Notificaciones.** Solo locales y sincronizadas cada 6 horas como mucho; sin push. Android puede retrasarlas en reposo.
- **Recibos pendientes de aprobación.** Un recibo subido por una cuenta que no es de administración espera la aprobación del documento; después hay que pulsar **Reintentar vínculo**. Los vínculos pendientes no se incluyen en la copia portable por biblioteca.
- **Sin QR de inicio de sesión.** El QR solo descarga el APK; no inicia sesión ni configura el servidor.
- **Equipo de compilación.** Sin él encendido no se publica nada. El APK generado no se comparte entre despliegues.
- **`426 Upgrade Required`.** La app lo interpreta, pero la API todavía no lo emite; la compatibilidad se controla con `minSupportedVersionCode`.

## Pruebas

Automáticas: pruebas JVM de los plugins (`android:test`), lint de Android y compilación del APK de depuración en CI; pruebas de los scripts de Android en Vitest (`npx vitest run scripts/android`); pruebas de la API para el lector de APK, la verificación y publicación, el equipo de compilación, los enlaces de vídeo, los recordatorios y los recibos (`apps/api/tests/apk.test.ts`, `android-releases.test.ts`, `android-builder.test.ts`, `media-stream-links.test.ts`, `home-reminders*.test.ts`, `receipt-links.test.ts`); y pruebas de interfaz de la administración Android, el vídeo y los recibos.

Pendientes en dispositivo real y con Docker (se registran en la [ficha](evolution/phase-12-android.md#evidencias-pendientes)).
