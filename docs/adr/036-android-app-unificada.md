# 036 · Aplicación Android unificada

Estado propuesto, pendiente de aprobación del usuario.

Ampliado por el [ADR 037](037-android-por-despliegue.md): el `applicationId` fijo, la firma en CI y la carga de vídeos en memoria quedan sustituidos por una identidad por despliegue, la compilación en un equipo local emparejado, la verificación del APK en el servidor y los enlaces de vídeo firmados. El resto de esta decisión sigue vigente.

## Contexto

La app Android empaquetaba solo el frontend de Photos y dependía de la sesión web para Documents, Home y Authentication. El respaldo automático, las cargas grandes, el escaneo de documentos y las actualizaciones necesitan funciones del sistema que la WebView no ofrece: acceso persistente a la galería, trabajo en segundo plano que sobreviva al cierre de la app, cámara, notificaciones e instalación de paquetes. La familia usa un servidor privado, a veces con una CA propia y accesible por WireGuard, y no quiere depender de una tienda de aplicaciones ni de servicios de Google. No hay JDK ni SDK de Android en los equipos de desarrollo.

## Decisión

- Una sola aplicación Capacitor (`applicationId` `dev.julidiossa.photos`) reúne los cuatro frontends. La compilación en modo `android` los fusiona en un único `webDir` con las mismas rutas que sirve Nginx (`/`, `/auth/`, `/documents/`, `/home/`), y `MainActivity` resuelve el `index.html` de cada módulo para las rutas de la SPA.
- Las funciones del sistema se implementan como plugins Capacitor propios en Java (`SecureSession`, `PhotosDevice`, `PhotosFiles`, `PhotosTransfer`, `PhotosBackup`, `PhotosNotifications`, `PhotosUpdate`). No se usan Kotlin ni plugins de terceros. Las únicas dependencias nuevas son AndroidX WorkManager (trabajo persistente con restricciones de red y carga) y AndroidX Biometric (bloqueo local). El paquete `@photos/native` ofrece adaptadores TypeScript y paneles React comunes a los frontends.
- Las subidas usan sesiones reanudables por desplazamiento (`/api/v1/uploads/sessions`) con una única cola nativa para la subida manual, el respaldo, lo compartido y las capturas.
- El APK firmado se compila solo en GitHub Actions, en un entorno con aprobación, y se distribuye desde el propio servidor de Photos (`/api/v1/android/release`). La app verifica tamaño, SHA-256, paquete, versión y firmante antes de abrir el instalador del sistema. No hay GitHub Release pública.
- La app confía en las CA del sistema y, opcionalmente, en el certificado público de la CA privada incluido al compilar. No confía en CA del usuario ni permite tráfico sin cifrar.
- La distribución y la configuración de Android no dependen de Private Server. El servidor solo necesita las variables `ANDROID_RELEASES_DIR` y `ANDROID_PUBLIC_DOWNLOAD`.
- La app no gestiona VPN: fuera de casa se usa la app oficial de WireGuard.

## Alternativas consideradas

- Una app por frontend: cuatro firmas, cuatro actualizaciones y sesiones separadas para la misma familia.
- Cargar los frontends desde el servidor (`server.url`): la app dejaría de abrir sin conexión y la seguridad dependería del contenido remoto.
- Plugins comunitarios de Capacitor para archivos, fondo y notificaciones: más dependencias que revisar, varios requieren Kotlin o Firebase y no cubren la cola reanudable.
- Google Play o F-Droid: requiere cuentas y revisiones externas para una app familiar; el AAB sigue disponible si se decide más adelante.
- Notificaciones push (FCM): introduce servicios de Google y un canal saliente desde el servidor privado.

## Consecuencias

- El código Java solo se compila en CI. Cada cambio nativo necesita una ejecución del flujo `Android` y pruebas en dispositivo real antes de publicar.
- El almacén de firma es crítico: perderlo obliga a reinstalar la app en todos los teléfonos. Su custodia corresponde al propietario. [Firma](../mobile.md#firma)
- El respaldo automático está sujeto a WorkManager, Doze y a las optimizaciones de batería de cada fabricante; no es inmediato.
- Los recordatorios son locales y solo se actualizan al abrir la app.
- Cambiar la CA privada requiere publicar antes un APK que la conozca.
- La app de prueba anterior (`dev.photos.starter`) queda como una aplicación distinta que se desinstala tras migrar.
