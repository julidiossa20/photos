# Importar fotos y vídeos

[Volver a la guía](README.md)

Esta página explica la importación disponible. Conserva tus archivos de origen y comprueba el resultado en Photos antes de reorganizar o retirar tu copia.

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

[Ver el selector de carpeta en una versión anterior de la pantalla móvil](../evidence/stability/actual-importaciones-movil.png)

La selección de carpeta depende del navegador. El formulario admite hasta 50.000 archivos y 16 GiB por carpeta. La conexión, el tiempo de envío, el espacio temporal y el límite individual también se aplican. Las fotos y los vídeos sin JSON pueden conservar los datos que traigan en el propio archivo. Si hay un JSON ambiguo, Photos evita aplicarlo como si su asociación fuera segura.

## Importar ZIP o varias partes desde el servidor

Si la persona que administra Photos ha habilitado la bandeja para tu cuenta, en **Importaciones** aparecerá **Importar ZIP o carpetas de la bandeja del servidor**.

1. Pide que coloque en la bandeja las partes de la misma exportación. Conserva los ZIP originales.
2. Marca las partes que pertenecen al mismo Takeout y pulsa **Revisar contenido**.
3. Comprueba el número de archivos compatibles, los que no tienen JSON y las coincidencias dudosas. Pulsa **Iniciar importación**.
4. Comprueba el estado al finalizar. Si falta una parte, reúne la exportación completa con quien administra Photos para decidir cómo incorporarla.

Si la bandeja no aparece, usa el selector de carpeta para una exportación extraída o consulta con la persona administradora. Puede usar la [guía técnica para importar varias partes o carpetas del servidor](../imports.md#uso-de-la-cli).

## Si falta un archivo o falla el envío

- Comprueba el formato, la carpeta elegida y el estado del último trabajo. Busca el archivo por nombre y revisa **Archivo** si Takeout lo marcó como archivado.
- Una importación cancelada conserva los archivos ya incorporados. Si faltan archivos, conserva tus fuentes y revisa lo pendiente antes de volver a enviar.
- Si dos archivos tienen el mismo nombre pero contenido distinto, ambos se conservan. Cuando Photos verifica que el contenido es idéntico dentro de una cuenta, reutiliza los bytes y conserva las procedencias disponibles.
- La pantalla actual informa el avance y el historial de trabajos de Takeout. Conserva tus fuentes ante errores. Un archivo que no se incorporó correctamente aún no está protegido por Photos.
