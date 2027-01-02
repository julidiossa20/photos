# 030 · Subida documental sin destino y documentos relacionados

Estado propuesto para revisión.

## Contexto

La subida de documentos fallaba con archivos sueltos. El navegador enviaba como etiqueta de importación «Importación del 1/1/2027» y la API la validaba con el esquema de nombres de archivo, que prohíbe `/`. Todas las cargas sin carpeta de origen recibían `400 INVALID_INPUT`; solo las carpetas, cuya etiqueta es el nombre de la carpeta, funcionaban. Además, la carpeta de destino era obligatoria aunque la bandeja de entrada es un estado lógico y la persona solo quería dejar los documentos pendientes de organizar.

Las relaciones entre documentos (`document_links`) ya existían, pero la interfaz no distinguía con claridad cuándo usar un anexo y cuándo una relación.

## Decisión

**Etiqueta de importación como texto libre.** `batchLabel` usa un esquema propio: hasta 255 caracteres sin caracteres de control. El cliente, además, genera la fecha en formato largo («1 de enero de 2027») para que se lea bien en Organizar.

**Destino opcional con carpeta «Bandeja de entrada».** Cada documento necesita `folder_id` para heredar permisos, por lo que no se crea un documento sin carpeta. Cuando `POST /documents/upload` llega sin `folder` y con `mode=inbox`, la API usa la carpeta principal llamada «Bandeja de entrada» visible para la cuenta. Si no existe y la cuenta administra la biblioteca, la crea dentro de la misma transacción. Una cuenta sin acceso a esa carpeta recibe `409 DOCUMENT_INBOX_UNAVAILABLE` y la interfaz le pide elegir una carpeta. `mode=folder` sigue exigiendo destino. La carpeta nace sin concesiones familiares, como cualquier carpeta nueva.

**Subida por lotes en el cliente.** La pantalla ofrece tres entradas: selección de archivos, selección de carpeta y arrastrar y soltar con lectura de carpetas mediante `DataTransferItem.webkitGetAsEntry`. La ruta relativa se guarda junto al archivo, porque `webkitRelativePath` está vacío en los archivos soltados. Cada archivo se envía por separado con progreso de bytes (`XMLHttpRequest` del cliente común); un error no detiene el lote y se puede reintentar solo lo fallido con el mismo identificador de carga.

**Anexo frente a relación.** Se mantiene el modelo existente: un anexo forma parte del documento (una fila de `documents` con `annex_of`) y una relación vincula dos documentos independientes (`document_links`, par ordenado sin dirección, con tipo y nota). La ayuda contextual de ambos bloques explica la diferencia y el diálogo de relación elige el documento en una lista de tarjetas.

## Consecuencias

No hay migraciones. La primera subida sin destino de un administrador crea una carpeta principal visible en la biblioteca; se puede renombrar, pero entonces la siguiente subida sin destino creará otra «Bandeja de entrada». Los miembros solo pueden usar el destino vacío si el administrador les concede acceso a esa carpeta. Las cargas anteriores que guardaron un punto de control en la pestaña se siguen reconociendo, porque la clave del archivo conserva el mismo formato cuando no hay ruta relativa. [Guía de Documents](../user-guide/documents.md#subir-e-importar-documentos) · [ADR 029](029-anexos-y-cronologia-documental.md)
