# Android

Capacitor 8 empaqueta `apps/web/dist`. El proyecto usa SDK 36, Android mínimo 7.0 (API 24) y la versión de Gradle del wrapper.

## Compilar en Docker

El contenedor trae Node, JDK 21, las herramientas oficiales de Android y Gradle. Ejecuta este comando desde la raíz con Docker BuildKit, acceso a los repositorios de dependencias y una URL HTTPS real para la API de la app. Revisa y acepta previamente la [licencia del SDK](https://developer.android.com/studio#terms-and-conditions).

```sh
docker build --platform linux/amd64 -f apps/web/Dockerfile.android --build-arg ANDROID_ACCEPT_SDK_LICENSES=yes --build-arg VITE_ANDROID_API_ORIGIN=https://api.example.invalid --output type=local,dest=./android-artifacts .
```

El build exporta el APK de depuración en `android-artifacts/apk/` y el AAB sin firma en `android-artifacts/aab/`. Puedes pasar `--build-arg ANDROID_APP_ID=dev.tuapp.proyecto`. Instala el APK en un dispositivo o emulador para probar la WebView y Android Keystore.

[Herramientas oficiales del SDK](https://developer.android.com/studio#command-line-tools-only)

## Trabajar con Android Studio

Instala Android Studio compatible, la plataforma Android 16 (API 36) y Platform Tools. La versión de la imagen del emulador puede ser distinta de la plataforma usada para compilar.

Selecciona un JDK 21 en **Settings → Build, Execution, Deployment → Build Tools → Gradle → Gradle JDK**. Si Android Studio trae una versión distinta de Java, puedes descargar JDK 21 desde ese selector. Para ejecutar `android:apk` o `android:aab` desde la terminal, define `JAVA_HOME` con la ruta de ese mismo JDK. Puedes definirlo en `.env.android.local` para aplicarlo solo a este proyecto. El Gradle Wrapper 8.14.3 requiere un JDK anterior a Java 25. [Configuración del JDK](https://developer.android.com/build/jdks?hl=es-419) · [Compatibilidad de Gradle](https://docs.gradle.org/current/userguide/compatibility.html)

1. Define `VITE_ANDROID_API_ORIGIN` como origen HTTPS de la API, sin ruta. Guarda el valor en `.env.android.local` en la raíz o expórtalo en el entorno. Para comprobar solo la sincronización y la compilación, puedes usar `https://api.example.invalid`. Para probar sesiones se requiere una API accesible. En el emulador de Android Studio, `10.0.2.2` apunta al anfitrión. Usa una URL y un certificado cuyo nombre o IP coincidan y que Android reconozca. En un teléfono físico usa DNS y la IP alcanzable del anfitrión por Wi-Fi o un entorno de pruebas TLS accesible.
2. Configura `ANDROID_APP_ID` en el entorno del proceso si quieres reemplazar `dev.photos.starter`. Gradle y Capacitor usan ese identificador. El namespace Java del plugin permanece fijo. Ajusta el nombre visible en `capacitor.config.ts` y en los recursos de Android.
3. Ejecuta `npm ci` y `npm run android:sync`. Sincronizar compila Vite con modo Android, copia sus recursos y actualiza el proyecto nativo. Ejecuta `npm run android:open` para abrirlo en Android Studio.
4. Ejecuta `npm run android:apk` para generar `apps/web/android/app/build/outputs/apk/debug/app-debug.apk`. `npm run android:aab` crea el bundle release en `app/build/outputs/bundle/release/`. Para APK o AAB firmado, usa **Build → Generate Signed Bundle / APK** en Android Studio.
5. Mantén el almacén de firmas y sus contraseñas fuera de Git y respáldalos con acceso restringido. Incrementa `versionCode` y ajusta `versionName` en `app/build.gradle` antes de distribuir.

La WebView usa `https://localhost` como origen interno. Mantén ese origen en `ANDROID_ORIGINS` o actualiza el servidor al cambiarlo. La API requiere HTTPS y el build Android valida la URL. Usa una WebView actualizada y conserva las protecciones de red. El layout respeta las áreas seguras y el manifiesto ajusta la pantalla al teclado. El botón Atrás recorre el historial, después vuelve al inicio o sale.

El puente `SecureSessionPlugin` usa una clave AES de Android Keystore con GCM provisto por el sistema. Guarda solo el refresh token cifrado en `getNoBackupFilesDir()`. Ante error de escritura no se conserva el access token ni se activa almacenamiento alternativo. Antes de publicar comprueba inicio de sesión, reinicio de la app, renovación, cierre, comportamiento offline, áreas seguras y navegación en un dispositivo real.

[Requisitos Capacitor 8](https://capacitorjs.com/docs/v8/getting-started/environment-setup)

## Cargas pendientes en Android

Desde **Biblioteca**, el selector del sistema permite añadir varias fotos o vídeos. Al activar **Conservar las cargas pendientes en este dispositivo**, Photos guarda una copia de la selección en el almacenamiento privado de la aplicación, por cuenta. La cola admite hasta 200 archivos y 256 MiB en total. Si se corta la conexión, vuelve a la biblioteca y toca **Reintentar pendientes**. Solo se reenvían archivos pendientes y se reutiliza el identificador de cada carga. Un archivo interrumpido se reenvía desde el comienzo.

La cola funciona con la aplicación abierta y se recupera al volver a iniciar sesión con la misma cuenta. Puedes quitar la selección desde la biblioteca. Los originales seleccionados siguen en el teléfono. Para respaldo automático se requiere una integración nativa con acceso persistente a los archivos seleccionados y trabajo sujeto a las restricciones de red y carga de Android. [Selector de fotos de Android](https://developer.android.com/training/data-storage/shared/photo-picker).
