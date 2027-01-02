# Importar fotos y vídeos

[Volver a la guía](README.md)

En **Subir** puedes elegir archivos, una carpeta o una exportación de Takeout descomprimida. Las aportaciones familiares de fotos y vídeos pasan por revisión. Para aprovechar los JSON de Takeout usa el asistente de administración.

Guarda recuerdos desde tu equipo o desde una exportación de Google Fotos. En **Importar fotografías y vídeos** verás cinco pasos. Empieza por **Origen**, espera al análisis, revisa el contenido, confirma la importación y consulta el resultado para organizarlo.

> **Importante.** Conserva tus archivos de origen hasta comprobar el resultado en Photos. Un archivo pendiente, incompatible o con error aún necesita su copia de origen.

La barra muestra los lotes enviados y se mantiene activa durante el análisis. Mantén la pestaña abierta hasta ver el resumen.

## Reanudar una carpeta o un ZIP grande

Abre Photos por HTTPS. En **Importaciones** elige **Google Takeout comprimido** para los ZIP o el origen de carpeta para los archivos sueltos. Elige los ZIP originales o prepara la carpeta. Por encima de 16 MiB, la carpeta pasa a la transferencia por fragmentos. Pulsa **Enviar y analizar**. La barra avanza cuando el servidor confirma cada fragmento.

1. Pulsa **Pausar transferencia** para interrumpir el env?o. Tambi?n puedes salir de la pantalla.
2. Al volver, selecciona **Continuar una transferencia**. Para una carpeta, vuelve a elegir la misma carpeta completa. Para los ZIP selecciona las partes pendientes. Conserva los nombres, rutas y contenidos.
3. Pulsa **Continuar y analizar**. Photos compara los fragmentos guardados con los originales. Esta comprobaci?n lee datos del equipo y puede tardar aunque la barra no avance.
4. Revisa la vista previa y confirma el destino. El procesamiento de la biblioteca se muestra aparte.

La preparaci?n se conserva durante 48 horas desde la ?ltima confirmaci?n de progreso. **Cancelar transferencia** descarta los fragmentos temporales de esa preparaci?n. Guarda los originales hasta comprobar el resultado.

## Subir archivos sueltos

1. Pulsa **Subir** o abre **Importaciones → Archivos individuales**.
2. Elige tus archivos. Pulsa **Analizar archivos** para preparar la revisión de JPEG, PNG y MP4.
3. Revisa el recuento y el destino. Pulsa **Iniciar importación** cuando esté listo.
4. Comprueba el informe y abre **Fotografías**. Una miniatura puede tardar después de que ya tengas guardado el original.

Si ya hay dos cargas en curso (por ejemplo, desde otra pestaña o de otra persona de la familia), el progreso muestra **En cola** y la subida empieza sola en cuanto hay turno. No hace falta volver a pulsar nada; mantén la página abierta.

### Detalles de Android

En la aplicación Android, **Subir** abre **Subir archivos**: **Elegir fotos y vídeos** abre la galería del teléfono y **Hacer foto** usa la cámara. Las subidas continúan aunque cierres la aplicación y, si se corta la conexión, siguen por donde iban: un vídeo grande no vuelve a empezar. Para que el teléfono suba solo las fotos nuevas, consulta [Photos en Android](android.md#respaldar-automáticamente-las-fotos-del-teléfono).

Durante la subida verás el archivo que se está enviando y cuántos están completados, pendientes o con error en **Configuración → Cargas del teléfono**. Un archivo con error no detiene el resto: pulsa **Reintentar errores** para enviar solo los que faltan; los completados no se vuelven a subir.

## Incorporar Google Takeout desde una carpeta

1. Abre **Importaciones → Carpetas** y marca **Google Fotos — Carpeta exportada**. Pulsa **Seleccionar carpeta de Takeout**.
2. Selecciona la carpeta completa **Takeout** o **Google Fotos**, con sus fotos, vídeos y fichas JSON.
3. Pulsa **Preparar carpeta**. Espera al recuento, elige el destino y confirma con **Iniciar importación**.

### Detalles de las carpetas de Takeout

El selector depende del navegador. La preparación admite hasta 50.000 archivos y 16 GiB por carpeta, con el límite individual del servidor. Las fichas JSON pueden incluir fechas y otros datos. Cuando Photos no encuentra una ficha o no puede identificar a qué foto corresponde, conserva los datos que puede leer del archivo.

## Importar una carpeta normal

1. Abre **Importaciones → Carpetas** y marca **Una carpeta de mi ordenador**. Selecciónala y pulsa **Analizar archivos**.
2. Mantén abierta la pestaña mientras se recibe y analiza. Abre **Carpetas preparadas** si vuelves en otra sesión después de completarse la recepción.
3. Revisa el recuento y elige si quieres conservar la estructura como carpetas virtuales y álbumes. Pulsa **Iniciar importación**.

## Límites de carga

En **Centro de control → Límites de carga** la administración ajusta el tamaño por foto o vídeo, documento y carpeta. Un campo vacío recupera el límite del servidor. La carpeta se transfiere en lotes y se revisa como una sola importación. Los archivos individuales deben respetar el límite de cada petición.

## Importar desde el servidor o un disco conectado

Usa esta opción para colecciones grandes que ya están en el servidor o en un disco USB conectado a él. Los archivos no viajan por tu navegador.

1. Si usas un disco, conéctalo al servidor. En Private Server abre **Almacenamiento → Importaciones locales**, busca el disco y pulsa **Montar para importar**. Private Server lo abre en solo lectura.
2. En Photos abre **Importaciones** y despliega **Importar desde el servidor o un disco conectado**. Pulsa **Actualizar lista**.
3. Elige qué carpetas importar. Un disco aparece como **disco completo** y también por sus carpetas principales. Marca el disco completo o algunas de sus carpetas, no ambas cosas. Pulsa **Revisar contenido**.
4. Revisa el análisis, elige el destino y pulsa **Iniciar importación**.
5. Cuando el historial muestre el trabajo como terminado, vuelve a Private Server y pulsa **Desmontar y retirar** antes de desconectar el disco.

> **Importante.** No desconectes ni desmontes el disco mientras la importación esté en curso. Si ocurre, vuelve a montarlo y usa **Reintentar importación**; Photos conserva lo que ya guardó.

Solo la cuenta de administración configurada puede usar esta bandeja. Cada importación admite hasta 50.000 archivos y 128 GiB, con un máximo de 2 GiB por archivo. Para un disco mayor, importa sus carpetas por separado. Photos omite carpetas de sistema como `System Volume Information`, `$RECYCLE.BIN` o los archivos ocultos.

En discos con formato Linux (ext4), los archivos conservan sus permisos. Si un archivo solo es legible por su propietario, Photos lo registrará como error de lectura; los discos FAT, exFAT y NTFS no tienen esta limitación.

## Elegir destinos y revisar resultados

- **Solo en Fotografías** es el destino inicial. Puedes elegir álbumes existentes, crear un álbum o conservar los grupos de origen cuando Photos ofrezca la estructura. Los años de Takeout se usan como referencia y las fotos sin grupo quedan en Fotografías.
- Antes de crear destinos, revisa el nombre o la estructura propuesta. Si un nombre ya existe, elige un álbum existente, cambia el nombre del nuevo álbum o conserva el destino **Solo en Fotografías**. Las etiquetas existentes son opcionales.
- Abre **Historial de importaciones** y elige un trabajo para consultar su progreso o su informe. Distingue los originales conservados, los existentes verificados y las entradas que necesitan atención. Usa **Mostrar más entradas** para avanzar y **Descargar informe JSON** para guardar una copia privada.
- Pulsa **Organizar esta importación** para abrir las fotos y vídeos de ese trabajo. [Cómo continuar en Organizar](organize.md)

![Informe de un lote de prueba con descarga y acceso a Organizar](../evidence/phase-05/importaciones-resultados.jpg)

## Si falta un archivo o falla el envío

- Si un lote quedó interrumpido y Photos conserva sus insumos, usa **Reintentar importación** desde el historial. Si faltaba parte del envío de una carpeta, vuelve a seleccionarla.
- **Cancelar importación** detiene lo pendiente. Las fotos y los vídeos guardados se conservan.
- Un archivo existente con el mismo contenido se verifica antes de reutilizarlo. Dos archivos de contenido distinto pueden compartir nombre.
- Si falla una miniatura, comprueba el informe y abre el original cuando esté disponible. Si hubo un error al conservarlo, guarda tu copia y revisa lo pendiente antes de volver a enviar.
