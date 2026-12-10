# Importar fotos y vídeos

[Volver a la guía](README.md)

Guarda fotos y vídeos en Photos desde tu equipo o desde una exportación de Google Fotos.

> **Importante.** Conserva tus archivos de origen hasta comprobar el resultado en Photos. Si un archivo queda pendiente o da error, conserva la copia que ya tienes.

## Subir archivos sueltos

1. Pulsa **Subir** en la cabecera o abre **Importaciones → Subir archivos**.
2. Elige uno o varios JPEG, PNG o MP4 y pulsa **Subir archivos**.
3. Espera al recuento de archivos guardados y revisa los errores. Usa **Reintentar pendientes** mientras conserves la selección. En el navegador, deja la página abierta durante el envío. El límite por archivo y el espacio disponible dependen del servidor.
4. Abre **Fotografías** y localízalos por fecha de captura o nombre. Una miniatura puede tardar después de que se haya guardado el original.

**Cancelar** detiene el envío en curso. Los archivos ya guardados se conservan. Si cerraste la página antes de completar la carga web, vuelve a seleccionar los archivos pendientes. En Android, si aparece **Conservar las cargas pendientes en este dispositivo**, puedes preparar la cola local para seguir al recuperar la conexión.

## Incorporar Google Takeout desde una carpeta

1. Conserva las partes de la exportación y sus JSON junto a las fotos y vídeos. Si tienes un ZIP, puedes extraerlo en tu equipo para usar el selector de carpeta, manteniendo las rutas de Takeout.
2. En **Importaciones → Importar desde Google Fotos**, elige **Seleccionar carpeta de Takeout**. Selecciona la carpeta completa **Takeout** o **Google Fotos**, con sus subcarpetas.
3. Comprueba el número de fotos, vídeos y JSON seleccionados y pulsa **Importar carpeta**. Mantén la pestaña abierta hasta que comience la importación. La cifra inicial se basa en los archivos seleccionados y todavía puede haber incidencias.
4. Consulta el estado y los errores en **Importaciones**. Puedes usar **Cancelar importación** o **Reintentar importación** cuando aparezcan. Si la transferencia quedó incompleta, vuelve a seleccionar la carpeta. Si Photos ya recibió la carpeta completa, puede reutilizarla para reintentar el procesamiento.
5. Si quieres crear un álbum a partir de una carpeta de origen que Photos reconoció, abre **Álbumes → Agrupaciones de Takeout** y usa **Crear álbum de esta agrupación**. Comprueba los resultados en Fotografías y en [Organizar](organize.md).

## Importar una carpeta normal

1. Abre **Importaciones** y elige **Carpetas y ZIP**.
2. Selecciona **Seleccionar una carpeta normal** y elige una carpeta del equipo que contenga JPEG, PNG o MP4.
3. Mantén la pestaña abierta hasta que finalice el análisis y la conservación.
4. Comprueba los resultados. Photos conserva la estructura solo como procedencia y no crea carpetas o álbumes sin autorización.

[Ver el selector de carpeta en una versión anterior de la pantalla móvil](../evidence/stability/actual-importaciones-movil.png)

### Detalles de las carpetas de Takeout

La selección de carpeta depende del navegador. El formulario admite hasta 50.000 archivos y 16 GiB por carpeta. También influyen la conexión, el tiempo de envío, el espacio temporal y el límite de cada archivo.

Los archivos JSON de Takeout son fichas que pueden incluir fechas y otros datos. Si falta una ficha, Photos puede usar los datos de la propia foto. Si no está claro a qué foto corresponde, evita aplicarla.

## Importar ZIP desde el navegador

1. Abre **Importaciones → Carpetas y ZIP**.
2. Selecciona uno o varios archivos `.zip` de la misma exportación.
3. Mantén la pestaña abierta mientras Photos recibe las partes. El límite actual es de 128 partes y 128 GiB.
4. Si la transferencia se interrumpe, conserva los archivos originales y vuelve a seleccionar las partes pendientes. Photos conserva las partes ya recibidas durante el periodo recuperable inicial de 48 horas.
5. Antes de cerrar el periodo, reenvía solamente las partes que falten o estén incompletas. Photos no elimina automáticamente una preparación que podría ser la única copia disponible.

## Importar ZIP o varias partes desde el servidor

Si la persona que administra Photos ha habilitado la bandeja para tu cuenta, en **Importaciones** aparecerá **Importar ZIP o carpetas de la bandeja del servidor**.

1. Pide que coloque en la bandeja las partes de la misma exportación. Conserva los ZIP originales.
2. Marca las partes que pertenecen al mismo Takeout y pulsa **Revisar contenido**.
3. Comprueba el número de archivos compatibles, los que no tienen JSON y las coincidencias dudosas. Pulsa **Iniciar importación**.
4. Comprueba el estado al finalizar. Photos muestra cinco estados: seleccionar, analizar, revisar, importar y organizar.
5. Revisa el destino predeterminado **Solo en Fotografías** antes de iniciar. El resultado separa los archivos conservados, los pendientes y los que tuvieron errores.
6. Usa **Mostrar más entradas** para recorrer el informe y **Descargar informe JSON** para conservar una copia privada en tu equipo.
7. Si quieres asignar los resultados a álbumes o etiquetas existentes, selecciónalos antes de iniciar. Photos no crea colecciones nuevas sin autorización.
8. Pulsa **Organizar esta importación** para revisar solamente los recuerdos de ese trabajo.
9. Si falta una parte, reúne la exportación completa con quien administra Photos para decidir cómo incorporarla.

Si la bandeja no aparece, usa el selector de carpeta para una exportación extraída o consulta con la persona administradora. Puede usar la [guía técnica para importar varias partes o carpetas del servidor](../imports.md#uso-de-la-cli).

## Si falta un archivo o falla el envío

- Comprueba el formato, la carpeta elegida y el estado del último trabajo. Busca el archivo por nombre y revisa **Archivo** si Takeout lo marcó como archivado.
- Una importación cancelada conserva los archivos ya incorporados. Si faltan archivos, conserva tus fuentes y revisa lo pendiente antes de volver a enviar.
- Si dos archivos tienen el mismo nombre pero contenido distinto, ambos se conservan. Cuando Photos verifica que el contenido es idéntico dentro de una cuenta, reutiliza los bytes y conserva las procedencias disponibles.
- La pantalla actual informa el avance y el historial de trabajos de Takeout. Conserva tus fuentes ante errores. Un archivo que no se incorporó correctamente aún no está protegido por Photos.
