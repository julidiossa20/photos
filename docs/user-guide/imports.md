# Importar fotos y vídeos

[Volver a la guía](README.md)

Las importaciones de carpetas y ZIP están disponibles en modo Administrador. En Mi perfil puedes enviar fotos y vídeos para revisión desde **Subir**. [Aportaciones familiares](family.md#enviar-una-aportación)

Guarda recuerdos desde tu equipo o desde una exportación de Google Fotos. En **Importar fotografías y vídeos** verás cinco pasos. Empieza por **Origen**, espera al análisis, revisa el contenido, confirma la importación y consulta el resultado para organizarlo.

> **Importante.** Conserva tus archivos de origen hasta comprobar el resultado en Photos. Un archivo pendiente, incompatible o con error aún necesita su copia de origen.

![El asistente de importación muestra las tres opciones de origen y el selector de ZIP](../evidence/phase-11/pulido-importaciones.png)

## Subir archivos sueltos

1. Pulsa **Subir** o abre **Importaciones → Archivos individuales**.
2. Elige tus archivos. Pulsa **Analizar archivos** para preparar la revisión de JPEG, PNG y MP4.
3. Revisa el recuento y el destino. Pulsa **Iniciar importación** cuando esté listo.
4. Comprueba el informe y abre **Fotografías**. Una miniatura puede tardar después de que ya tengas guardado el original.

### Detalles de Android

En Android, **Archivos individuales** envía los archivos al pulsar **Subir archivos**. Si aparece **Conservar las cargas pendientes en este dispositivo**, puedes mantener la selección para continuar cuando vuelva la conexión. Los destinos del asistente se usan desde **Carpetas y ZIP**.

## Incorporar Google Takeout desde una carpeta

1. Abre **Importaciones → Carpetas y ZIP** y marca **Google Fotos — Carpeta exportada**. Pulsa **Seleccionar carpeta de Takeout**.
2. Selecciona la carpeta completa **Takeout** o **Google Fotos**, con sus fotos, vídeos y fichas JSON.
3. Pulsa **Preparar carpeta**. Espera al recuento, elige el destino y confirma con **Iniciar importación**.

### Detalles de las carpetas de Takeout

El selector depende del navegador. La preparación admite hasta 50.000 archivos y 16 GiB por carpeta, con el límite individual del servidor. Las fichas JSON pueden incluir fechas y otros datos. Cuando Photos no encuentra una ficha o no puede identificar a qué foto corresponde, conserva los datos que puede leer del archivo.

## Importar una carpeta normal

1. Abre **Importaciones → Carpetas y ZIP** y marca **Una carpeta de mi ordenador**. Selecciónala y pulsa **Analizar archivos**.
2. Mantén abierta la pestaña mientras se recibe y analiza. Abre **Carpetas preparadas** si vuelves en otra sesión después de completarse la recepción.
3. Revisa el recuento y elige si quieres conservar la estructura como carpetas virtuales y álbumes. Pulsa **Iniciar importación**.

## Importar ZIP desde el navegador

1. En **Carpetas y ZIP**, marca **Google Fotos — Archivos ZIP**, selecciona las partes de la misma exportación y pulsa **Preparar archivos ZIP**. Photos muestra el estado de cada parte.
2. Si se interrumpe el envío, abre **Preparaciones ZIP**, elige tu trabajo y vuelve a seleccionar las partes pendientes. Las partes recibidas se conservan y se comprueban antes del análisis.
3. Cuando estén todas, pulsa **Revisar contenido de los ZIP**. Elige el destino y pulsa **Iniciar importación**.

### Detalles del periodo de preparación

El periodo inicial mostrado es de 48 horas. Las partes pueden permanecer reservadas después del vencimiento si Photos no puede asegurar que prescindir de ellas sea seguro. Conserva tus ZIP. La cuota y el espacio disponible pueden detener nuevas preparaciones. El límite es de 128 partes, 2 GiB por parte y 128 GiB en total.

## Importar ZIP o varias partes desde el servidor

Si tu cuenta tiene acceso a la bandeja del servidor, aparece **Importar ZIP o carpetas de la bandeja del servidor**.

1. Pide a la persona administradora que copie la carpeta o todos los ZIP de la misma exportación a la bandeja.
2. Marca las partes y pulsa **Revisar contenido**.
3. Comprueba las fotos, los vídeos y las incidencias. Elige el destino.
4. Pulsa **Iniciar importación**.

![Photos muestra el inventario y los destinos antes de iniciar la importación](../evidence/phase-05/importaciones-revision.jpg)

Si no ves la bandeja, usa el selector de carpeta o ZIP del navegador. [Guía técnica para administrar la bandeja](../imports.md#uso-de-la-cli)

## Elegir destinos y revisar resultados

- **Solo en Fotografías** es el destino inicial. Puedes elegir álbumes existentes, crear un álbum o conservar los grupos de origen cuando Photos ofrezca la estructura. Los años de Takeout se usan como referencia y las fotos sin grupo quedan en Fotografías.
- Antes de crear destinos, revisa el nombre o la estructura propuesta. Si un nombre ya existe, elige un álbum existente, cambia el nombre del nuevo álbum o conserva el destino **Solo en Fotografías**. Las etiquetas existentes son opcionales.
- Abre **Historial de importaciones** y elige un trabajo para consultar su progreso o su informe. Distingue los originales conservados, los existentes verificados y las entradas que necesitan atención. Usa **Mostrar más entradas** para avanzar y **Descargar informe JSON** para guardar una copia privada.
- Pulsa **Organizar esta importación** para abrir las fotos y vídeos de ese trabajo. [Cómo continuar en Organizar](organize.md)

![Informe de un lote de prueba con descarga y acceso a Organizar](../evidence/phase-05/importaciones-resultados.jpg)

## Si falta un archivo o falla el envío

- Si un lote quedó interrumpido y Photos conserva sus insumos, usa **Reintentar importación** desde el historial. Si faltaba parte del envío de una carpeta, vuelve a seleccionarla. Para ZIP, usa **Preparaciones ZIP**.
- **Cancelar importación** detiene lo pendiente. Las fotos y los vídeos guardados se conservan.
- Un archivo existente con el mismo contenido se verifica antes de reutilizarlo. Dos archivos de contenido distinto pueden compartir nombre.
- Si falla una miniatura, comprueba el informe y abre el original cuando esté disponible. Si hubo un error al conservarlo, guarda tu copia y revisa lo pendiente antes de volver a enviar.
