# Android · etapa posterior

## Estado

En desarrollo. Los bloques se implementan en paralelo en `develop` y el código nativo solo se compila en GitHub Actions. Pendiente de la primera ejecución del flujo `Android`, de las pruebas en dispositivo real, de la revisión independiente y de la aprobación del usuario. La [tabla de progreso](progress.md) registra el estado.

## Alcance

Convertir la app Android en el cliente móvil completo de Photos, Documents, Home y Authentication: subida y respaldo automático de la galería con colas persistentes y reanudables, escaneo y subida de documentos, descargas, recordatorios locales, bloqueo local, configuración del servidor en tiempo de ejecución y actualizaciones distribuidas desde el propio servidor. El [plan maestro](master-plan.md#posterior--android) recoge el objetivo general.

Fuera de alcance: notificaciones push, gestión de VPN dentro de la app, distribución en tiendas, iOS y eliminación de archivos del teléfono.

## Decisiones

- `applicationId` `dev.julidiossa.photos`, sustituible con `ANDROID_APP_ID`. El paquete Java `dev.photos.starter` no cambia. La app de prueba anterior se instala como otra aplicación y se desinstala tras migrar.
- Una única app Capacitor con los cuatro frontends fusionados y plugins Java propios; solo se añaden AndroidX WorkManager y Biometric. [ADR 036](../adr/036-android-app-unificada.md)
- Compilación nativa solo en CI. El APK firmado se genera en el entorno `android-release` con aprobación del propietario y se publica como artefacto privado, no como GitHub Release.
- La CA privada del servidor se incluye en el APK como certificado público (`ANDROID_TRUSTED_CA_FILE`). Sin CA del usuario, sin tráfico sin cifrar.
- `versionCode` se deriva de `X.Y.Z` como `X·1000000 + Y·1000 + Z`.
- Distribución desde Photos: `GET /api/v1/android/release` y `/apk`, publicación por administración o CLI. Descarga pública opcional con `ANDROID_PUBLIC_DOWNLOAD`.

## Bloques

1. **Plataforma nativa.** `applicationId`, versión y firma por variables; `network_security_config` con la CA incluida; fallback SPA por módulo en `MainActivity`; plugins `SecureSession` (servidor, renovación nativa, biometría), `PhotosDevice`, `PhotosFiles`, `PhotosTransfer`, `PhotosBackup`, `PhotosNotifications` y `PhotosUpdate`; pruebas JVM.
2. **Servidor.** Sesiones de carga reanudables (`/api/v1/uploads/sessions`), manifiesto y descarga del APK (`/api/v1/android/release`, `/api/v1/android/releases`), `ANDROID_RELEASES_DIR`, `ANDROID_PUBLIC_DOWNLOAD`, CLI de publicación y bloques de Nginx con límites por ruta.
3. **Núcleo web.** Paquete `@photos/native`, fusión de los frontends (`android:sync`), scripts `android:apk:release` y `android:test`, transporte de sesión Android, conexión con el servidor, **Configuración** del dispositivo, bloqueo biométrico, aviso de actualización, **Descargar aplicación Android** y publicación desde administración.
4. **Funciones por aplicación.** Paneles de respaldo, transferencias, notificaciones y almacenamiento; subida, descarga y visor en Photos; captura, escaneo a PDF, subida y descarga en Documents; recordatorios y flujos rápidos en Home; ajustes responsive.
5. **CI, publicación y documentación.** Flujo `.github/workflows/android.yml`, `scripts/android-release-manifest.mjs`, [guía técnica](../mobile.md), [guía de usuario](../user-guide/android.md), [despliegue](../deployment.md#aplicación-android) y este seguimiento.

## Criterios de aceptación

- El flujo `Android` compila el APK de depuración en cada pull request, ejecuta las pruebas JVM y el lint, y el APK contiene los cuatro frontends.
- El trabajo de publicación genera un APK firmado v2/v3 con el `applicationId`, `versionName` y `versionCode` esperados, no depurable, con manifiesto y SHA-256, y no deja el almacén de firma en el runner.
- La app se instala desde **Descargar aplicación Android**, se conecta al servidor por Wi-Fi de casa y por WireGuard con la CA privada, inicia sesión y conserva la sesión tras cerrarla.
- El respaldo automático sube fotos y vídeos nuevos de las carpetas elegidas con la app cerrada y tras reiniciar, respeta Wi-Fi y carga, no repite elementos y nunca borra archivos del teléfono.
- Un vídeo grande interrumpido continúa desde el último desplazamiento confirmado.
- Documents fotografía varias páginas y las une en un PDF que sube a la bandeja de entrada; Photos y Documents reciben archivos compartidos desde otras apps; las descargas quedan en `Download/Photos` (en Android 7–9, en la carpeta `Download` propia de la app).
- Los recordatorios llegan sin mostrar importes ni nombres en la pantalla de bloqueo.
- Una versión publicada en el servidor aparece como aviso y se instala solo si el firmante y la integridad coinciden.
- Cada funcionalidad tiene su artículo de ayuda comprobado contra la app.

## Límites aceptados

Documentados en [Android](../mobile.md#límites-conocidos) y, los que afectan al uso, en la [guía de usuario](../user-guide/android.md):

- Tras instalar esta versión cada persona inicia sesión una vez más: al fijar el servidor se borra el refresh token heredado de las versiones de prueba.
- Si se rechaza el permiso de ubicación de fotos (`ACCESS_MEDIA_LOCATION`), las fotos leídas del teléfono llegan sin ubicación GPS.
- Los vídeos protegidos se cargan completos en memoria antes de reproducirse.
- Los recibos de Home llegan a la bandeja de Documents y se vinculan a mano.
- Sin inicio de sesión por QR ni notificaciones push.
- La API no emite todavía `426`; la compatibilidad se aplica con `minSupportedVersionCode`.

## Evidencias pendientes

Ninguna de estas comprobaciones se ha hecho todavía; requieren la primera compilación de CI y un teléfono real:

- Primera ejecución correcta de los trabajos **APK de depuración** y **APK firmado**.
- Matriz de dispositivos: al menos Android 7 (API 24), 10, 13, 14 con acceso parcial a fotos, y 15 o superior; un fabricante con optimización de batería agresiva.
- Instalación, actualización de `N` a `N+1`, rechazo de un APK con otra firma y migración desde `dev.photos.starter`.
- Conexión con la CA privada en Wi-Fi, WireGuard y red móvil sin VPN (error esperado), y mensajes de diagnóstico `dns`, `tls` y `unreachable`.
- Respaldo con la app cerrada, en Doze y tras reiniciar; reanudación de un vídeo de más de 1 GiB.
- Pérdida o conservación de la ubicación GPS de las fotos respaldadas en Android 10 o superior.
- Capturas de la guía de usuario con datos sintéticos y comprobación de sus recorridos en el teléfono.
