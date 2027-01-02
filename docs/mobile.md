# Android

Guía técnica de la aplicación Android de Photos: arquitectura, compilación, firma, publicación y diagnóstico. La [guía de usuario](user-guide/android.md) explica la instalación y el uso diario. La decisión de arquitectura está en el [ADR 036](adr/036-android-app-unificada.md) y el seguimiento en la [ficha de la fase](evolution/phase-12-android.md).

## Arquitectura

Una sola aplicación Capacitor 8 (`apps/web/android`) reúne Photos, Authentication, Documents y Home. `npm run android:sync` compila los cuatro frontends en modo `android` y los fusiona en un único `webDir` (`apps/web/dist-android`):

| Ruta dentro de la app          | Frontend             |
| ------------------------------ | -------------------- |
| `https://localhost/`           | `apps/web` (Photos)  |
| `https://localhost/auth/`      | `apps/auth-web`      |
| `https://localhost/documents/` | `apps/documents-web` |
| `https://localhost/home/`      | `apps/home-web`      |

La WebView sirve los archivos desde el APK con el origen `https://localhost`. `MainActivity` devuelve el `index.html` de cada módulo cuando una navegación no corresponde a un archivo, igual que Nginx en la web. El servidor debe conservar `https://localhost` en `ANDROID_ORIGINS`.

Las funciones del sistema pasan por plugins Capacitor propios escritos en Java, sin Kotlin ni dependencias externas salvo AndroidX WorkManager y Biometric:

| Plugin                | Responsabilidad                                                                                                |
| --------------------- | -------------------------------------------------------------------------------------------------------------- |
| `SecureSession`       | Servidor configurado, refresh token cifrado con Android Keystore, renovación única y bloqueo biométrico local. |
| `PhotosDevice`        | Versión instalada, estado de la red, diagnóstico de conexión con el servidor y uso de almacenamiento.          |
| `PhotosFiles`         | Selector de fotos, documentos, cámara, PDF de páginas escaneadas, archivos compartidos, descargas y abrir.     |
| `PhotosTransfer`      | Cola persistente de subidas con WorkManager y cargas reanudables.                                              |
| `PhotosBackup`        | Respaldo automático de carpetas de la galería a través de la misma cola.                                       |
| `PhotosNotifications` | Canales por categoría y recordatorios locales.                                                                 |
| `PhotosUpdate`        | Descarga, verificación y apertura del instalador del sistema para una versión nueva.                           |

El paquete `@photos/native` (`packages/native`) expone esos plugins en TypeScript con errores normalizados (`cancelled`, `permission_denied`, `unavailable`, `not_found`, `invalid`, `network`, `tls`, `dns`, `unreachable`, `auth`, `server`, `integrity`, `storage_full`) y paneles React reutilizables (respaldo, transferencias, notificaciones, almacenamiento). En un navegador los adaptadores responden `unavailable` y cada frontend conserva su comportamiento web. Los archivos nunca cruzan el puente en base64: se pasan URI `content://` y el código nativo los lee por streaming.

### Reutilización

- La interfaz es la misma que en la web. Lo específico de Android se limita a `@photos/native`, a la pantalla **Configuración** del dispositivo en Authentication y a los puntos de entrada de subida, descarga y escaneo de cada frontend.
- La sesión sigue el modelo web: access token en memoria y refresh token cifrado en el dispositivo. La WebView y los trabajos en segundo plano renuevan el token con la misma llamada nativa (`SecureSession.refresh`), protegida por un bloqueo de proceso.
- Las cargas usan el protocolo reanudable de la API (`/api/v1/uploads/sessions`), también disponible para la web.

## Entorno

La compilación oficial se hace en GitHub Actions ([Compilación en CI](#compilación-en-ci)). Para compilar en un equipo propio:

- Node 24 y npm 11 (`npm ci` en la raíz).
- JDK 21. En Android Studio elige **Settings → Build, Execution, Deployment → Build Tools → Gradle → Gradle JDK**. Para la terminal define `JAVA_HOME` con ese JDK, en el entorno o en `.env.android.local`. El Gradle Wrapper requiere un JDK anterior a Java 25. [Configuración del JDK](https://developer.android.com/build/jdks?hl=es-419)
- Android SDK con la plataforma Android 16 (API 36), Build Tools 36.0.0 y Platform Tools. La app funciona desde Android 7.0 (API 24).
- Android Studio compatible con Capacitor 8 si quieres depurar la WebView o usar el emulador. [Requisitos de Capacitor 8](https://capacitorjs.com/docs/v8/getting-started/environment-setup)

`apps/web/Dockerfile.android` compila dentro de Docker, para quien no tenga el SDK instalado, solo un APK de depuración y un AAB sin firmar. Nunca recibe el almacén de firma: el APK firmado se genera únicamente en CI. La CA privada opcional se pasa como secreto BuildKit `android_trusted_ca` (`--secret id=android_trusted_ca,src=ca.pem`), así no queda en los argumentos ni en las capas de la imagen. Revisa y acepta antes la [licencia del SDK](https://developer.android.com/studio#terms-and-conditions):

```sh
docker build --platform linux/amd64 -f apps/web/Dockerfile.android --build-arg ANDROID_ACCEPT_SDK_LICENSES=yes --build-arg VITE_ANDROID_API_ORIGIN=https://photos.example.invalid --output type=local,dest=./android-artifacts .
```

## Comandos

| Comando                       | Resultado                                                                                                                                                                                      |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run android:web`         | Compila los cuatro frontends en modo Android y los fusiona en `apps/web/dist-android` (`scripts/android-web.mjs`).                                                                             |
| `npm run android:sync`        | Ejecuta `android:web` y después `cap sync android` en `apps/web`.                                                                                                                              |
| `npm run android:open`        | Abre `apps/web/android` en Android Studio.                                                                                                                                                     |
| `npm run android:test`        | Ejecuta las pruebas unitarias JVM de los plugins (`testDebugUnitTest`). No sincroniza: ejecuta antes `android:sync`.                                                                           |
| `npm run android:apk`         | APK de depuración en `apps/web/android/app/build/outputs/apk/debug/app-debug.apk`.                                                                                                             |
| `npm run android:apk:release` | APK firmado en `apps/web/android/app/build/outputs/apk/release/app-release.apk`. Pasa `--require-signing`, que fija `ANDROID_REQUIRE_SIGNING=true`: Gradle falla si falta algún dato de firma. |
| `npm run android:aab`         | Bundle en `app/build/outputs/bundle/release/`, firmado solo si hay datos de firma. Solo hace falta para una tienda.                                                                            |
| `node scripts/android.mjs`    | Ejecuta una tarea Gradle permitida: `assembleDebug`, `assembleRelease`, `bundleRelease`, `testDebugUnitTest`, `lintDebug`.                                                                     |

`scripts/android.mjs` carga `.env.android.local` (fuera de Git) si existe. Variables de compilación:

| Variable                                                                 | Uso                                                                                                                  |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `VITE_ANDROID_API_ORIGIN`                                                | Origen HTTPS del servidor, sin ruta, que aparece propuesto al abrir la app. La persona puede cambiarlo después.      |
| `ANDROID_APP_ID`                                                         | Identificador de la aplicación. Por omisión `dev.julidiossa.photos`. El paquete Java `dev.photos.starter` no cambia. |
| `ANDROID_VERSION_NAME`                                                   | Versión visible. Por omisión, la de `apps/web/package.json`.                                                         |
| `ANDROID_VERSION_CODE`                                                   | Entero creciente que Android compara al actualizar. Por omisión `1`.                                                 |
| `ANDROID_KEYSTORE_FILE`                                                  | Ruta del almacén de firma. Sin ella la versión de publicación no se firma y `android:apk:release` falla.             |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Datos de firma. Nunca se escriben en registros ni en archivos del repositorio.                                       |
| `ANDROID_TRUSTED_CA_FILE`                                                | PEM opcional con el certificado público de la CA privada del servidor.                                               |
| `ANDROID_GIT_REVISION`                                                   | Revisión opcional que se muestra en **Acerca de**.                                                                   |

## Servidor configurable

La primera pantalla (**Conecta con tu servidor**) pide la dirección y propone `VITE_ANDROID_API_ORIGIN`. Solo acepta `https://` y un dominio sin rutas ni credenciales. Antes de guardar, la app comprueba la conexión con `PhotosDevice.probeServer`, que distingue errores de DNS, certificado, red y tiempo de espera, y después consulta la API para confirmar que acepta el origen de la app. Cambiar de servidor desde **Configuración → Preferencias → Conexión con el servidor** (o desde **Servidor** en la pantalla de inicio de sesión) pide confirmación porque cierra la sesión y descarta la cola de transferencias y el estado del respaldo del servidor anterior. Las fotos del teléfono no se tocan.

El refresh token se guarda por servidor. Al fijar el servidor por primera vez, `SecureSession.setServer` borra el token heredado de las versiones de prueba (`refresh.v1`), que no estaba asociado a ningún servidor. Por eso, tras instalar esta versión, cada persona inicia sesión una vez más.

### Versión incompatible

Si una llamada a la API responde `426 Upgrade Required`, la app considera que el cliente es incompatible y muestra un aviso con **Actualizar**, que lleva a **Configuración → Aplicación**. La API actual no emite todavía ese código: la compatibilidad se controla con `minSupportedVersionCode` del manifiesto, que bloquea la app con **Actualiza Photos para continuar** cuando la versión instalada es menor.

## Certificados

La app confía en las CA del sistema y, si se compiló con `ANDROID_TRUSTED_CA_FILE`, en la CA privada incluida en `res/raw` mediante `network_security_config`. No confía en CA instaladas por el usuario, no permite tráfico sin cifrar y la versión de publicación no tiene excepciones de depuración.

- El archivo contiene solo el certificado público de la CA (PEM). La clave privada de la CA nunca se usa en la compilación.
- Renovar el certificado del servidor con la misma CA no requiere un APK nuevo.
- Si cambia la CA (nueva raíz, caducidad o sustitución), publica primero un APK compilado con la CA nueva **y** la anterior mientras convivan, o con la nueva antes de cambiar el servidor. Un teléfono con un APK que no conoce la CA del servidor muestra un error de certificado y no puede descargar la actualización desde Photos: habría que instalar el APK nuevo a mano.
- El flujo de CI avisa si la CA caduca en menos de 90 días.

## Conexión en casa y fuera de casa

Photos no gestiona VPN. En la red de casa el teléfono llega al servidor por Wi-Fi. Fuera de casa, usa la [aplicación oficial de WireGuard](https://play.google.com/store/apps/details?id=com.wireguard.android) con el perfil que proporcione quien administra el servidor. El nombre del servidor debe resolverse igual en ambas redes, para que coincida con el certificado. `PhotosDevice.getNetwork` informa si hay VPN activa y si la red es medida; la pantalla de diagnóstico lo muestra cuando no hay conexión.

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

El selector de fotos, el selector de documentos y la cámara se usan mediante intents del sistema, así que la app no declara `CAMERA` ni permisos de escritura. Las descargas se guardan con MediaStore en `Download/Photos` desde Android 10; en Android 7–9 (API menor que 29) van a la carpeta `Download` propia de la app (`Android/data/<appId>/files/Download`), que Android borra al desinstalarla. Con `ACCESS_MEDIA_LOCATION` concedido, `LocalFiles.openSource` abre los elementos de MediaStore con `MediaStore.setRequireOriginal`, así que el tamaño, la copia a la bandeja de salida y la subida leen el mismo original sin recortes; si el sistema lo rechaza, usa la copia normal. Cada sesión de subida recuerda qué variante envió y, si cambia al reanudar, empieza otra sesión para no mezclar bytes de ambas.

## Respaldo automático

Está desactivado por omisión. En **Configuración → Almacenamiento y sincronización → Respaldo automático** se eligen fotos, vídeos o ambos, solo Wi-Fi (o permitir datos móviles), solo cargando, si se incluyen los archivos anteriores y las carpetas de la galería. Sin carpetas seleccionadas se respaldan todas. Si se incluyen los anteriores, la app muestra una estimación (número y tamaño) antes de confirmar. Un trabajo periódico de WorkManager (cada 6 horas) y un disparador de cambios de MediaStore (entre 1 y 10 minutos tras una foto nueva) encolan los elementos nuevos en la misma cola de transferencias (`source: 'backup'`). La app recuerda por servidor qué elementos ya se subieron o rechazó el servidor, así que no los vuelve a importar. Nunca borra archivos del teléfono.

Límites reales de Android:

- WorkManager decide el momento exacto de cada trabajo. El respaldo no es instantáneo: **Sincronizar ahora** fuerza una pasada.
- En reposo (Doze) y con la app en un grupo de espera bajo, Android retrasa el trabajo hasta las ventanas de mantenimiento, la carga o la apertura de la app.
- Algunos fabricantes detienen procesos en segundo plano con optimizaciones propias. Si el respaldo se queda parado, excluye Photos de la optimización de batería en los ajustes del teléfono. [Don't kill my app](https://dontkillmyapp.com/)
- Android 15 limita el tiempo total de los servicios en primer plano de tipo `dataSync`. Una cola muy grande continúa en la siguiente ejecución.

## Cargas reanudables

- **Reanudar la cola.** Las transferencias se guardan en WorkManager y sobreviven al cierre de la app y al reinicio del teléfono. Al volver la red, continúan los elementos pendientes sin pulsar nada.
- **Reanudar un archivo.** Cada archivo abre una sesión `POST /api/v1/uploads/sessions` y envía fragmentos con `Upload-Offset`. Si se corta la conexión, la app consulta el desplazamiento confirmado y sigue desde ahí. Un vídeo de varios GiB no empieza de cero. Si la sesión caduca (`expiresAt`), el archivo se vuelve a enviar desde el comienzo.
- Dos carriles para subidas manuales y uno para el respaldo, reintentos con espera exponencial y un máximo de 8 intentos. Si el archivo de origen desaparece o se revoca su permiso, queda como fallido con el error `not_found`.
- La subida manual usa cualquier red por omisión. El respaldo respeta sus restricciones de Wi-Fi y carga.
- El servidor detecta duplicados: el elemento queda como `duplicate` y no ocupa espacio.

La cola anterior de la web en Android (copias en almacenamiento privado, reenvío desde el comienzo) queda sustituida por `PhotosTransfer`. Si quedaban archivos en ella, **Subir archivos** avisa de cuántos eran para volver a seleccionarlos.

## Notificaciones

Son locales: no hay notificaciones push ni servicios de Google. La app programa los recordatorios (facturas, documentos que vencen, calendario) cada vez que se abre y los vuelve a programar tras reiniciar. Si nadie abre la app, no recibe recordatorios de cambios hechos desde otro dispositivo. Usan alarmas inexactas, así que pueden llegar con unos minutos de diferencia. Cada categoría tiene su canal y la pantalla de bloqueo muestra una versión genérica, sin importes ni nombres de documentos.

## Firma

Android solo actualiza una app si el APK nuevo tiene el mismo `applicationId` y la misma firma. Perder el almacén de firma obliga a desinstalar y a instalar una app nueva en todos los teléfonos.

Crea el almacén una sola vez, en un equipo de confianza, con el `keytool` de un JDK 21:

```sh
keytool -genkeypair -v -storetype PKCS12 -keystore photos-release.p12 -alias photos -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Photos, O=Familia"
```

`keytool` pide una contraseña. En un almacén PKCS12 la contraseña del almacén y la de la clave son la misma: usa ese valor para `ANDROID_KEYSTORE_PASSWORD` y `ANDROID_KEY_PASSWORD`, y `photos` para `ANDROID_KEY_ALIAS`. La huella SHA-256 del firmante aparece con `keytool -list -v -keystore photos-release.p12`.

Copia de seguridad del propietario:

- Guarda `photos-release.p12` y su contraseña en un gestor de contraseñas y en una copia cifrada fuera de línea (por ejemplo, un USB cifrado guardado aparte).
- No lo subas nunca a Git, al servidor de Photos, a TerraMaster, a imágenes Docker ni a artefactos de CI.
- Comprueba una vez al año que la copia abre con `keytool -list`.

## Versionado

`versionCode` debe crecer en cada publicación; Android rechaza instalar un número menor. El flujo de CI lo deriva de la versión `X.Y.Z` como `X·1000000 + Y·1000 + Z` (por ejemplo, `1.2.3` → `1002003`). `minSupportedVersionCode` indica la última versión que sigue funcionando con el servidor: súbelo solo cuando un cambio rompa la compatibilidad, y la app pedirá actualizar a quien tenga una versión anterior.

## Compilación en CI

`.github/workflows/android.yml` tiene dos trabajos:

- **APK de depuración** (`build`): en cada pull request y en cada push a `develop` que toque `apps/`, `packages/`, `scripts/android*`, `package*.json` o el propio flujo. Sincroniza, ejecuta `android:test`, el lint de Android (falla con errores, no con avisos) y `assembleDebug`, comprueba que el APK contiene `assets/public/{index.html,auth/index.html,documents/index.html,home/index.html}` y guarda el APK como artefacto durante 7 días. No usa secretos.
- **APK firmado** (`release`): solo en el repositorio principal, al lanzar el flujo a mano (**Actions → Android → Run workflow**) o al publicar una etiqueta `android-vX.Y.Z`. Usa el entorno `android-release`, compila sin cachés, verifica la firma v2/v3, el `applicationId`, el `versionCode`, el `versionName` y que no sea depurable, genera el manifiesto con `scripts/android-release-manifest.mjs` y guarda APK, `android-release.json` y `SHA256SUMS` como artefacto durante 30 días. No crea una GitHub Release pública. El almacén de firma se elimina al terminar, también si falla.

Configuración en GitHub (una sola vez, en **Settings → Environments → New environment** `android-release`):

1. Añade como revisor obligatorio al propietario y limita las ramas y etiquetas de despliegue a `main`, `develop` y `android-v*`.
2. Secretos del entorno: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
3. Variables del entorno: `ANDROID_API_ORIGIN` (obligatoria, origen `https://` del servidor), `ANDROID_TRUSTED_CA_PEM` (opcional, contenido PEM del certificado público de la CA) y `ANDROID_MIN_SUPPORTED_VERSION_CODE` (opcional, `1` por omisión).

Con [GitHub CLI](https://cli.github.com/), desde la carpeta del almacén:

```sh
base64 -w0 photos-release.p12 | gh secret set ANDROID_KEYSTORE_BASE64 --env android-release
gh secret set ANDROID_KEYSTORE_PASSWORD --env android-release
gh secret set ANDROID_KEY_ALIAS --env android-release --body photos
gh secret set ANDROID_KEY_PASSWORD --env android-release
gh variable set ANDROID_API_ORIGIN --env android-release --body https://photos.example.org
gh variable set ANDROID_TRUSTED_CA_PEM --env android-release < ca.crt
```

En Windows PowerShell obtén la cadena base64 con `[Convert]::ToBase64String([IO.File]::ReadAllBytes('photos-release.p12'))`. `gh secret set` sin `--body` pide el valor sin mostrarlo.

## Publicación

1. Publica la versión: crea y sube una etiqueta anotada `android-vX.Y.Z` cuyo mensaje sean las notas (una por línea), o lanza el flujo a mano con `versionName`, notas separadas con `|` y, si hace falta, `versionCode` y `minSupportedVersionCode`.
2. Aprueba el despliegue en el entorno `android-release` y espera a que termine el trabajo **APK firmado**.
3. Descarga el artefacto `photos-android-X.Y.Z` desde el resumen de la ejecución: contiene el APK, `android-release.json`, `release-notes.txt` y `SHA256SUMS`. Comprueba `SHA256SUMS` y la huella del firmante del resumen.
4. Publica el APK en Photos con los datos de `android-release.json`:
   - Desde el panel de administración: en Mi espacio familiar abre **Administración → Almacenamiento**. La tarjeta **Aplicación Android** pide **APK firmado**, **Nombre de versión**, **Código de versión**, **Código mínimo admitido**, **Android mínimo (nivel de API)** y **Novedades** (una por línea). Copia los valores de `android-release.json` y pulsa **Publicar versión**. **Retirar versiones anteriores** borra del servidor los APK antiguos y conserva el actual.
   - Desde el servidor, con `node apps/api/dist/modules/android/cli.js publish` en el contenedor `api`. El comando completo está en [Despliegue](deployment.md#aplicación-android).
5. La API sirve el manifiesto en `GET /api/v1/android/release` y el APK en `GET /api/v1/android/release/apk`. Las apps instaladas comparan su `versionCode` y muestran el aviso de actualización. `DELETE /api/v1/android/releases/previous` borra las versiones anteriores guardadas en el servidor.

Configuración del servidor: `ANDROID_RELEASES_DIR` y `ANDROID_PUBLIC_DOWNLOAD` en [Despliegue](deployment.md#aplicación-android).

## Instalación y actualización

- **Instalar.** Abre Photos en el navegador del teléfono, entra y elige **Descargar aplicación Android** en el menú del avatar (lleva a **Configuración → Aplicación**). Con `ANDROID_PUBLIC_DOWNLOAD=true` la tarjeta también aparece en la pantalla de inicio de sesión y la descarga no requiere sesión. Android pide permitir instalar apps desde el navegador.
- **Actualizar.** La app comprueba el manifiesto al abrirse (como mucho una vez al día, salvo que la actualización sea obligatoria) y desde **Configuración → Aplicación → Actualizaciones**. Descarga el APK, comprueba tamaño, SHA-256, nombre del paquete, que el `versionCode` sea mayor y que el firmante coincida con el instalado, y abre el instalador del sistema. No instala en silencio. Borra el APK descargado al terminar.

### Migrar desde el APK de prueba

Los APK de prueba anteriores usaban `dev.photos.starter` y otra firma. La app nueva (`dev.julidiossa.photos`) se instala junto a la antigua como una aplicación distinta y no hereda su sesión ni su cola.

1. Abre la app antigua y espera a que no queden cargas pendientes (o súbelas desde la web).
2. Instala la app nueva, conecta el servidor e inicia sesión.
3. Comprueba que ves tus fotos y desinstala la app antigua.

## Límites conocidos

- **Ubicación de las fotos.** Si la persona rechaza el permiso de ubicación de fotos, Android 10+ quita las coordenadas GPS de lo que lee la app y esas fotos llegan sin ubicación. El permiso se puede dar más tarde en los ajustes del teléfono; solo afecta a las subidas posteriores.
- **Vídeo protegido.** La WebView no puede añadir la sesión (Bearer) a `<video>` ni a `<img>`, así que los archivos protegidos se descargan con `fetch` y se muestran desde memoria (`useBlobUrl`). Un vídeo se carga completo antes de empezar: uno grande tarda y consume memoria.
- **Recibos de Home.** Un recibo compartido hacia la app con la opción **Documentos** llega a la bandeja de entrada de Documents; la vinculación con un pago de Home se hace a mano.
- **Sin QR.** No hay inicio de sesión ni configuración del servidor mediante código QR.
- **Notificaciones.** Solo locales, sin push (ver [Notificaciones](#notificaciones)).

## Diagnóstico

| Síntoma                                 | Causa probable y solución                                                                                                                                                                     |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dns` al conectar                       | El nombre no se resuelve en esta red. Conéctate al Wi-Fi de casa o activa WireGuard. Comprueba el DNS del perfil.                                                                             |
| `tls` al conectar                       | El certificado no es válido para ese nombre o su CA no está incluida en el APK. Revisa el nombre exacto y `ANDROID_TRUSTED_CA_FILE` en la compilación.                                        |
| `unreachable` o `timeout`               | El servidor no responde desde esta red. Comprueba Wi-Fi, WireGuard y que el proxy esté activo.                                                                                                |
| `http` o `api` en la comprobación       | `http`: la dirección no es la raíz de Photos o el servidor falla; abre `https://servidor/api/v1/ready`. `api`: el servidor no acepta el origen `https://localhost`; revisa `ANDROID_ORIGINS`. |
| La sesión se cierra al abrir la app     | El refresh token caducó o fue revocado (`auth`). Vuelve a iniciar sesión.                                                                                                                     |
| El respaldo no avanza                   | Revisa permisos, las restricciones de Wi-Fi/carga y la optimización de batería del fabricante. WorkManager puede tardar.                                                                      |
| La actualización falla con `integrity`  | El APK descargado no coincide con el manifiesto o tiene otra firma. Vuelve a publicar el artefacto correcto.                                                                                  |
| «App no instalada» al actualizar a mano | Firma distinta o `versionCode` menor. Usa el APK firmado por CI con un número mayor.                                                                                                          |
| `storage_full`                          | Libera espacio. **Limpiar caché** en **Configuración → Almacenamiento y sincronización** no toca originales, sesión ni cargas pendientes.                                                     |

Para depurar la WebView de un APK de depuración, conecta el teléfono por USB y abre `chrome://inspect` en Chrome del equipo. Los registros nativos se ven con `adb logcat`.

## Pruebas

Automáticas, en cada pull request: pruebas JVM de los plugins (`android:test`), lint de Android, compilación del APK de depuración y comprobación del contenido web. El script de manifiesto tiene pruebas en Vitest (`scripts/android-release-manifest.test.mjs`).

Pendientes en dispositivo real (se registran en la [ficha](evolution/phase-12-android.md#evidencias-pendientes)): instalación y actualización firmada, inicio de sesión y restauración, bloqueo biométrico, CA privada en Wi-Fi y WireGuard, respaldo con la app cerrada y tras reiniciar, reanudación de un vídeo grande, selector de fotos y documentos, escaneo a PDF, compartir hacia Photos, descargas, notificaciones en la pantalla de bloqueo y navegación con el botón Atrás en los cuatro módulos.
