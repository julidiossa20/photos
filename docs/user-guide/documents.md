# Documentos

[Volver a la guía](README.md)

Guarda contratos, facturas, certificados y digitalizaciones en la misma cuenta familiar. Abre el selector de aplicaciones y elige **Documents**. Para volver a tus fotos, elige **Photos** en ese mismo menú.

## Subir e importar documentos

1. Abre **Subir** y elige la carpeta de destino. Si administras la biblioteca y aún no hay carpetas, crea una primero.
2. Selecciona archivos, arrástralos a la zona de carga o elige una carpeta del equipo. Activa la conservación de subcarpetas si tu cuenta puede organizarlas.
3. Revisa el resultado de cada archivo. Puedes cancelar o reintentar en la misma ventana. Para continuar tras recargar la misma pestaña, abre **Subir** y vuelve a elegir los archivos. La aplicación comprueba las incorporaciones que ya quedaron guardadas.

**Resultado.** Una factura de ejemplo aparece en su carpeta y, cuando termina la lectura, puedes buscarla por palabras del contenido.

Para guardar facturas de varios años, elige la carpeta que contiene todos los años y conserva su estructura. Los archivos con el mismo nombre pueden convivir. Los originales idénticos comparten espacio y cada entrada conserva su nombre y su ubicación.

## Organizar documentos

En escritorio, el menú lateral muestra las carpetas principales y abre la rama que estás consultando. Sobre la lista aparece la ruta completa. En móvil, abre las carpetas desde sus tarjetas y usa la ruta para volver al nivel anterior.

Pulsa **Carpeta** desde Documentos para crear una carpeta principal, o desde una carpeta existente para crear una subcarpeta. Usa la ruta superior para volver al nivel anterior. Abre un documento y elige **Editar datos y destino** para cambiar su nombre, descripción, fecha, etiquetas o ubicación. Usa la selección múltiple para mover o archivar varios documentos.

Pulsa **Añadir a Favoritos** para volver a encontrar un documento desde **Favoritos**. Usa **Archivo** para guardar documentos fuera de la vista principal. El administrador puede mover documentos a **Papelera** y restaurarlos. Los miembros pueden solicitar la retirada de un documento que ven.

## Controlar vencimientos

Para pasaportes, seguros, permisos de residencia o certificados:

1. Abre el documento y elige **Editar datos y destino**.
2. Rellena **Fecha de vencimiento (opcional)** y guarda.
3. Consulta **Vencimientos** en el menú lateral. Los documentos aparecen ordenados del que vence antes al que vence después.

Cada documento muestra una etiqueta: **Vigente**, **Próximo vencimiento** cuando faltan 60 días o menos, o **Vencido** cuando la fecha ya pasó. Para quitar el seguimiento, borra la fecha y guarda. Los documentos archivados o en Papelera no aparecen en Vencimientos.

## Leer y descargar

1. Abre un PDF de ejemplo. Avanza con los botones del visor o con las flechas izquierda y derecha cuando la vista tenga el foco.
2. Usa el ajuste al ancho, el zoom o la pantalla completa para leer los detalles.
3. Pulsa **Descargar original** para guardar el mismo archivo que se subió.

**Resultado.** Puedes leer un PDF de varias páginas y guardar una copia del original. Las imágenes y los documentos ofimáticos compatibles se muestran en el mismo visor.

Usa **Descargar original** para guardar el archivo exacto que se subió. Si la vista previa tarda o falla, la descarga sigue disponible con el acceso correspondiente. **Historial** muestra los cambios disponibles. Usa **Tab** para recorrer controles y **Escape** para cerrar un diálogo.

## Buscar dentro de documentos

Escribe un nombre, una etiqueta o una palabra del contenido. Puedes acotar por formato, fecha o tamaño. Por ejemplo, busca «electricidad» para encontrar una factura aunque su nombre sea genérico. El sistema lee PDF de texto, documentos ofimáticos y digitalizaciones en español e inglés. La preparación tarda más en documentos largos o escaneados y la calidad depende de la imagen.

## Dar acceso a la familia

Primero concede Documents a la cuenta desde [Authentication](authentication.md#asignar-aplicaciones). Después, en **Centro de control**, asigna **Consultar** u **Organizar** a una carpeta principal de Documents. La asignación se aplica a sus subcarpetas. Consultar permite ver y descargar documentos publicados. Organizar también permite gestionar el contenido de esa rama.

Las aportaciones de familiares pasan por revisión. En **Mis aportaciones** puedes consultar el envío. El administrador puede aprobarlo o rechazarlo en **Aportaciones pendientes**. Antes de mover un documento sensible, comprueba quién tiene acceso a la carpeta de destino. Cierra sesión al terminar en un equipo compartido.

## Formatos y recuperación

Se admiten PDF, JPEG, PNG, TXT, CSV, DOCX, XLSX, PPTX, ODT, ODS y ODP. Los archivos de texto y CSV tienen vista previa cuando termina el procesamiento. Puedes buscarlos por contenido y descargar el original. El límite general por documento es configurable en el servidor (`DOCUMENT_MAX_BYTES`, 256 MiB por omisión) y el de TXT y CSV es de 8 MiB. Los formatos antiguos DOC, XLS y PPT y los TIFF requieren conversión previa.

Un original demasiado grande o complejo para procesar se conserva igualmente. El visor informa el estado real: preparando, vista previa disponible, texto indexado por completo o parcialmente, texto no disponible o procesamiento fallido. Cuando falla, pulsa **Reintentar procesamiento** para volver a intentarlo sin peligro para el original. Los PDF muy largos muestran la vista previa de las primeras páginas y el recuento total; el texto indexado puede ser parcial y la búsqueda cubre solo esa parte.

Editar, archivar o enviar a Papelera conserva el original. El administrador puede retirar una carpeta completa desde su ficha: la aplicación muestra primero cuántas subcarpetas y documentos se afectan y pide confirmar esos totales exactos. Las carpetas retiradas se listan en la vista Papelera y se restauran de arriba hacia abajo. Si pierdes acceso a un documento, consulta al administrador para que revise el permiso o lo restaure desde Papelera. Quien administra el servidor puede respaldar conjuntamente los documentos y recuerdos mediante la [copia integral](../backup.md).
