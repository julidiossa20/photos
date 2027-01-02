# 037 · Aplicación Android por despliegue

Estado propuesto, pendiente de aprobación del usuario. Amplía el [ADR 036](036-android-app-unificada.md).

## Contexto

El ADR 036 fijaba un único `applicationId` (`dev.julidiossa.photos`) y compilaba y firmaba el APK solo en GitHub Actions. Con Photos portable ([ADR 035](035-despliegue-portable.md)) hay varios despliegues independientes (la casa, otra familia, un mini-PC de prueba) y cada uno necesita su app: con el mismo identificador, instalar la de un servidor sustituiría la del otro y una clave compartida permitiría que un despliegue publicara actualizaciones para los teléfonos de otro. Además, firmar en CI obliga a guardar la clave en GitHub, publicar exige copiar archivos a mano entre la CI y el servidor, y quien administra no tiene JDK ni SDK de Android.

Dos problemas más salieron en el uso real. La WebView no puede añadir la sesión (`Authorization: Bearer`) a un `<video>`, así que la app descargaba el vídeo entero en memoria antes de reproducirlo. Y el servidor confiaba en el manifiesto que acompañaba al APK: un error en el equipo que compila podía publicar un APK de depuración o de otra identidad.

## Decisión

- **Una app por despliegue, con identidad permanente.** Cada despliegue guarda en PostgreSQL (`android_identity`, una fila) su `instanceId`, `applicationId`, nombre visible, origen y, opcionalmente, una CA pública. Se crea sola la primera vez con un identificador `dev.julidiossa.photos.i<8 caracteres>` y el origen de `WEB_ORIGINS`. El `applicationId` no se puede cambiar tras la primera publicación y el firmante queda fijado con ella. Una instalación que ya publicó `dev.julidiossa.photos` lo adopta. Se exporta e importa como JSON sin secretos para mover el despliegue.
- **Compilación en un equipo local emparejado, modelo _pull_.** Un ordenador de confianza ejecuta `npm run android:builder`, se empareja con un código de un solo uso (10 minutos) y recibe un token propio de ámbito limitado, guardado en el servidor solo como hash. El botón **Generar y publicar APK** crea un trabajo; el equipo lo recoge con conexiones salientes, compila en Docker la revisión desplegada (`APP_REVISION`/`APP_BRANCH`, entregadas por Private Server) solo si `ci.yml` la aprobó, firma y sube el resultado. El servidor solo envía datos, nunca órdenes, rutas ni repositorios; el repositorio de origen está fijado en el asistente.
- **Una clave por identidad, fuera del servidor y de CI.** Cada identidad tiene su PKCS12 en `~/.photos-android/keystores/` del equipo de compilación, creado solo la primera vez que se publica, con copia de recuperación cifrada (`npm run android:signing -- backup`). Nunca se regenera una clave existente. El despliegue no recibe secretos de firma.
- **Verificación del APK en el servidor.** Antes de publicar, la API lee el APK con un lector ZIP/AXML y un verificador de firmas v2/v3 escritos en Node, sin herramientas externas ni dependencias nuevas, y comprueba firma, firmante fijado, `applicationId` de la identidad, compilación _release_, versión creciente y coherencia del manifiesto. Una única función atiende el botón, la publicación manual y la línea de comandos. La publicación es atómica sobre el volumen dedicado `android-releases`, que guarda la versión actual y la anterior.
- **Enlaces de vídeo firmados.** El reproductor pide un enlace de corta duración (10 minutos) firmado con HMAC derivado de `JWT_SECRET`, ligado al usuario, la sesión, el cliente, el recurso y la variante, y reproduce directamente desde el servidor con rangos HTTP. Cada petición revalida la sesión.
- La CI solo compila y prueba el APK de depuración. La publicación firmada en CI queda como opción desactivada (`ANDROID_CI_RELEASE`).

## Alternativas consideradas

- Mantener un `applicationId` común: las apps de varios despliegues se sustituirían entre sí y compartirían clave.
- Compilar en el propio servidor: exige el SDK de Android y Gradle en producción, más superficie de ataque y la clave de firma junto a los datos.
- Firmar en GitHub Actions con un secreto por despliegue: la clave sale del control del propietario, hay que dar de alta un entorno por despliegue y publicar sigue siendo manual.
- Que el servidor se conecte al equipo de compilación (_push_): obliga a exponer un puerto en un ordenador doméstico.
- Verificar con `apksigner` o `aapt2` en el servidor: añade un JDK y el SDK a la imagen de la API.
- Vídeos con cookie de sesión o un servicio intermedio: la sesión es un Bearer en almacenamiento seguro y no hay cookie que la WebView envíe; un servicio más no aporta frente a un token firmado de corta duración.

## Consecuencias

- Cada despliegue necesita una vez un equipo emparejado y una copia de recuperación de su clave. Perder la clave o cambiar el `applicationId` obliga a reinstalar la app en todos los teléfonos. [Firma](../mobile.md#firma)
- Las instalaciones que usaban `dev.julidiossa.photos` conservan su app al adoptar la identidad; las nuevas obtienen otro identificador y su app convive con las de otros despliegues.
- Un APK generado para un despliegue lleva su origen incorporado y no permite cambiar de servidor.
- El volumen `android-releases` es regenerable y no entra en las copias; la identidad sí, dentro de PostgreSQL. La copia portable por biblioteca no la incluye.
- El contrato de Private Server debe ser la versión 2 para declarar el volumen temporal y entregar la revisión desplegada. Sin ella, el asistente compila el último cambio aprobado de la rama.
- La API gana un lector de APK propio que hay que mantener si Android cambia el formato de firma.
- Los enlaces de vídeo son válidos durante 10 minutos para quien los obtenga; la revalidación de la sesión en cada petición limita el riesgo.
