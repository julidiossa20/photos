# Almacenamiento híbrido de la biblioteca multimedia

**Estado** — Aceptado al iniciar la fase 1.

## Contexto

El estudio encontró originales de hasta unos 259 MB, metadatos adicionales de Takeout y desacuerdos con EXIF. Photos necesita preservar el original, consultar una cronología y recuperar el catálogo tras un fallo de disco o de base.

## Decisión

Mantener el monolito modular de Express y PostgreSQL. Persistir originales inmutables y artefactos portables en un volumen privado. PostgreSQL será responsable del catálogo, las relaciones y los metadatos operativos. Las copias JSON versionadas podrán regenerarse. Conservar los JSON de origen con sus bytes exactos.

Usar claves relativas y SHA-256 por biblioteca. Registrar por separado las apariciones de origen y las membresías. La publicación del archivo precede a la transacción del catálogo y el resultado se puede reconciliar. Véanse [almacenamiento](../storage.md), [metadatos](../metadata.md) e [importación](../imports.md).

## Alternativas consideradas

Guardar originales en PostgreSQL como `BYTEA` concentraría archivos pesados y catálogo en el mismo respaldo. Usar exclusivamente archivos y JSON complicaría consultas, relaciones y coordinación de escrituras. Un servicio externo de objetos agrega infraestructura y queda fuera del alcance inicial.

## Consecuencias

Los respaldos deben cubrir ambos medios. Se debe probar la publicación exclusiva y la verificación de la raíz en los sistemas de archivos soportados. Los metadatos portables tendrán una demora de sincronización recuperable. Las herramientas de extracción, ZIP y procesamiento se evaluarán en sus fases con sus licencias, límites y efecto en Docker y CI.

La fase 1 usa enlaces duros en el mismo sistema de archivos para publicar de forma exclusiva. El marcador de identidad se crea durante el aprovisionamiento explícito. Compose exige además que la ruta sea un punto de montaje real. Un volumen que no admite los enlaces o el marcador no puede activarse.
