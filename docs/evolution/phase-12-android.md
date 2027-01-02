# Android · etapa posterior

## Estado

En desarrollo. La primera etapa (bloques 1 a 5) y la [segunda etapa](#segunda-etapa-una-app-por-despliegue) están implementadas en `develop`. Pendiente de la primera compilación real con el equipo de compilación, de las pruebas en dispositivo real, de la revisión independiente y de la aprobación del usuario. La [tabla de progreso](progress.md) registra el estado.

## Alcance

Convertir la app Android en el cliente móvil completo de Photos, Documents, Home y Authentication: subida y respaldo automático de la galería con colas persistentes y reanudables, escaneo y subida de documentos, descargas, recordatorios locales, bloqueo local, configuración del servidor en tiempo de ejecución y actualizaciones distribuidas desde el propio servidor. El [plan maestro](master-plan.md#posterior--android) recoge el objetivo general.

Fuera de alcance: notificaciones push, gestión de VPN dentro de la app, distribución en tiendas, iOS y eliminación de archivos del teléfono.

## Decisiones

- Una app por despliegue con identidad permanente en PostgreSQL: `applicationId` propio (`dev.julidiossa.photos.i…`, o `dev.julidiossa.photos` adoptado si ya estaba publicado), nombre, origen y CA pública. El paquete Java `dev.photos.starter` no cambia. La app de prueba anterior se instala como otra aplicación y se desinstala tras migrar. [ADR 037](../adr/037-android-por-despliegue.md)
- Una única app Capacitor con los cuatro frontends fusionados y plugins Java propios; solo se añaden AndroidX WorkManager y Biometric. [ADR 036](../adr/036-android-app-unificada.md)
- El APK firmado se compila en un equipo local emparejado (modelo _pull_, Docker) con una clave por identidad que nunca sale de ese equipo y su copia de recuperación. La CI compila solo el APK de depuración; la publicación firmada en CI queda desactivada salvo `ANDROID_CI_RELEASE`.
- Con una CA privada, su certificado público se incluye en el APK (CA pública de la identidad o `ANDROID_TRUSTED_CA_FILE`). Sin CA del usuario, sin tráfico sin cifrar.
- `versionName` sale de `apps/web/package.json`; el `versionCode` lo asigna el servidor y siempre crece.
- Distribución desde Photos: `GET /api/v1/android/release` y `/apk`, publicación con el botón **Generar y publicar APK**, la publicación manual de emergencia o la CLI, siempre con verificación del APK en el servidor. Descarga pública opcional con `ANDROID_PUBLIC_DOWNLOAD`.

## Bloques

1. **Plataforma nativa.** `applicationId`, versión y firma por variables; `network_security_config` con la CA incluida; fallback SPA por módulo en `MainActivity`; plugins `SecureSession` (servidor, renovación nativa, biometría), `PhotosDevice`, `PhotosFiles`, `PhotosTransfer`, `PhotosBackup`, `PhotosNotifications` y `PhotosUpdate`; pruebas JVM.
2. **Servidor.** Sesiones de carga reanudables (`/api/v1/uploads/sessions`), manifiesto y descarga del APK (`/api/v1/android/release`, `/api/v1/android/releases`), `ANDROID_RELEASES_DIR`, `ANDROID_PUBLIC_DOWNLOAD`, CLI de publicación y bloques de Nginx con límites por ruta.
3. **Núcleo web.** Paquete `@photos/native`, fusión de los frontends (`android:sync`), scripts `android:apk:release` y `android:test`, transporte de sesión Android, conexión con el servidor, **Configuración** del dispositivo, bloqueo biométrico, aviso de actualización, **Descargar aplicación Android** y publicación desde administración.
4. **Funciones por aplicación.** Paneles de respaldo, transferencias, notificaciones y almacenamiento; subida, descarga y visor en Photos; captura, escaneo a PDF, subida y descarga en Documents; recordatorios y flujos rápidos en Home; ajustes responsive.
5. **CI, publicación y documentación.** Flujo `.github/workflows/android.yml`, `scripts/android-release-manifest.mjs`, [guía técnica](../mobile.md), [guía de usuario](../user-guide/android.md), [despliegue](../deployment.md#aplicación-android) y este seguimiento.

## Segunda etapa: una app por despliegue

Implementada y pendiente de revisión independiente y de la aprobación del usuario. [ADR 037](../adr/037-android-por-despliegue.md) · [Guía técnica](../mobile.md) · [Guía de usuario](../user-guide/android.md#para-administradores)

### Alcance entregado

- **Identidad por despliegue.** Tabla `android_identity` con `instanceId`, `applicationId`, nombre, origen y CA pública; adopción de `dev.julidiossa.photos` si ya estaba publicado; `applicationId` bloqueado tras la primera publicación; exportación e importación sin secretos.
- **Equipo de compilación.** `npm run android:builder` (`pair`, `run`, `once`, `status`, `unpair`), emparejamiento con código de un solo uso, token propio guardado como hash, trabajos por modelo _pull_ con latidos, cancelación y registros redactados; solo compila revisiones con `ci.yml` correcto.
- **Firma por identidad.** `npm run android:signing` (`init`, `status`, `backup`, `restore`, `adopt`) con copia de recuperación cifrada; nunca se regenera una clave.
- **Un botón.** **Generar y publicar APK** en **Configuración → Aplicación → Aplicación Android** (con el modo administrador activo), con 8 etapas, progreso, **Cancelar**, **Reintentar** y **Consultar registros**; la revisión desplegada llega como `APP_REVISION`/`APP_BRANCH` desde Private Server.
- **Verificación en el servidor.** Lector ZIP/AXML y verificador de firmas v2/v3 en Node; una única función de verificación y publicación atómica para el botón, la publicación manual y la CLI.
- **Almacenamiento.** Volumen `android-releases` temporal (contrato 2 de Private Server) con la versión actual y la anterior, límite de 300 MiB y limpieza automática.
- **Vídeo.** Enlaces firmados de 10 minutos con reproducción por rangos en la web y en Android, sin cargar el vídeo en memoria.
- **Recordatorios.** `GET /api/v1/home/reminders` con identificadores estables y sincronización nativa cada 6 horas y bajo demanda.
- **Recibos.** Subida con vínculo a la factura o el movimiento (`link_kind`, `link_id`), reintento y descarte de vínculos pendientes.
- **CI.** El flujo `Android` solo compila y prueba la depuración; la publicación firmada requiere `ANDROID_CI_RELEASE`.

### Evidencias de la segunda etapa

| Comprobación                                                | Resultado                                                                                       |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Pruebas rápidas (`npm run test:quick`): API, web y paquetes | 70 archivos, 395 pruebas correctas                                                              |
| Pruebas de los scripts de compilación, firma y asistente    | 42 pruebas correctas                                                                            |
| Pruebas JVM de Android y análisis de las 48 clases Java     | 18 pruebas correctas                                                                            |
| Formato, lint, tipos, `build` y `android:web`               | Correctos                                                                                       |
| Integración y migraciones con PostgreSQL                    | CI (`38ea53e`): 79 archivos, 466 pruebas correctas; `ReceiptLinks` y `AndroidBuilder` aplicadas |
| Compilación Gradle, lint Android y APK de depuración        | CI correcta                                                                                     |
| Compilación real con Docker y publicación                   | Pendiente                                                                                       |
| Pruebas en dispositivo                                      | Pendiente                                                                                       |

## Criterios de aceptación

- El flujo `Android` compila el APK de depuración en cada pull request, ejecuta las pruebas JVM y el lint, y el APK contiene los cuatro frontends.
- **Generar y publicar APK** genera en el equipo emparejado un APK firmado v2/v3 con el `applicationId` de la identidad, el `versionName` y el `versionCode` asignado, no depurable, y el servidor lo verifica antes de publicarlo. La CI no usa ningún almacén de firma salvo con `ANDROID_CI_RELEASE`.
- Dos despliegues tienen apps distintas que conviven en el mismo teléfono, y un fallo en cualquier etapa deja servida la versión publicada.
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
- Un APK generado para un despliegue no permite cambiar de servidor.
- Los recordatorios se revisan cada 6 horas como mínimo; Android puede retrasarlos.
- El QR solo sirve para descargar el APK; sin inicio de sesión por QR ni notificaciones push.
- La identidad Android y los vínculos de recibos pendientes no están en la copia portable por biblioteca, solo en la copia coordinada de PostgreSQL.
- La API no emite todavía `426`; la compatibilidad se aplica con `minSupportedVersionCode`.

## Evidencias pendientes

Ninguna de estas comprobaciones se ha hecho todavía; requieren Docker, el equipo de compilación y un teléfono real:

- Primera ejecución correcta del trabajo **APK de depuración** en CI y primera publicación real con **Generar y publicar APK** en un equipo emparejado.
- Dos despliegues con apps distintas instaladas a la vez en el mismo teléfono; actualización de una app adoptada desde `dev.julidiossa.photos`.
- Rechazo en el servidor de un APK de depuración, de otra identidad y con otra firma; cancelación y reintento de una generación; equipo apagado mientras el trabajo espera.
- Recuperación en otro equipo con **Importar identidad** y `android:signing restore`, publicando una actualización que los teléfonos aceptan.
- Reproducción de un vídeo largo con saltos y renovación del enlace en Android y en la web.
- Sincronización de recordatorios: pago desde el ordenador que retira el aviso, sin duplicados, y **Sincronizar ahora**.
- Recibo adjuntado sin conexión que se vincula al volver la red, y vínculo pendiente de aprobación.
- Matriz de dispositivos: al menos Android 7 (API 24), 10, 13, 14 con acceso parcial a fotos, y 15 o superior; un fabricante con optimización de batería agresiva.
- Instalación, actualización de `N` a `N+1`, rechazo de un APK con otra firma y migración desde `dev.photos.starter`.
- Conexión con la CA privada en Wi-Fi, WireGuard y red móvil sin VPN (error esperado), y mensajes de diagnóstico `dns`, `tls` y `unreachable`.
- Respaldo con la app cerrada, en Doze y tras reiniciar; reanudación de un vídeo de más de 1 GiB.
- Pérdida o conservación de la ubicación GPS de las fotos respaldadas en Android 10 o superior.
- Capturas de la guía de usuario con datos sintéticos y comprobación de sus recorridos en el teléfono.
