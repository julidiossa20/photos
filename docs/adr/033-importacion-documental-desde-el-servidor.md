# 033 · Importación documental desde un disco del servidor

Estado propuesto para revisión.

## Contexto

Private Server ya importa fotos desde un USB o disco conectado al servidor mediante la bandeja local de Photos: `TAKEOUT_INBOX` se monta en solo lectura, los discos aparecen como fuentes con identificador estable y solo la cuenta `TAKEOUT_INBOX_OWNER` puede usarla. Documents solo admitía subidas desde el navegador, lo que obliga a copiar miles de archivos a través de la red local.

## Decisión

Documents ofrece `/api/v1/documents/local-imports` sobre la misma bandeja, el mismo actor autorizado y el mismo recorrido seguro de carpetas y ZIP de Photos (profundidad y rutas limitadas, sin enlaces simbólicos, comprobación de identidad, tamaño y CRC al leer). Cada archivo entra por la ingesta oficial de Documents, compartida con `POST /upload`: límites, detección de contenido, copia temporal con publicación atómica, bandeja de entrada por defecto, subcarpetas, lote de importación y ruta de origen.

A diferencia de la subida desde el navegador, la importación del servidor omite los documentos cuyo SHA-256 ya existe en la biblioteca fuera de la Papelera, porque un disco se vuelve a conectar con frecuencia. Cada archivo recibe un identificador de carga derivado del lote, su ruta y su identidad, de modo que reanudar el mismo lote no crea copias.

El trabajo corre en el proceso de la API dentro del contexto de la petición: cada transacción vuelve a comprobar la sesión y el rol, y un cambio de permisos lo detiene. Primero cuenta archivos y bytes reales y después importa; un archivo rechazado se anota y el resto continúa; los errores que afectarían a todos los archivos detienen el trabajo para reanudarlo.

## Consecuencias

No hay migraciones ni rutas públicas. El estado del trabajo vive en memoria (20 trabajos recientes, uno activo por biblioteca) y se pierde al reiniciar la API; el lote persistido permite continuar sin duplicar. Documents todavía no tiene una pantalla propia para esta importación: la inicia Private Server con el [contrato publicado](../evolution/phase-12-documents.md#contrato-para-private-server). [ADR 030](030-subida-sin-destino-y-relaciones.md)
