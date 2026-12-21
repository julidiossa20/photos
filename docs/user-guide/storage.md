# Almacenamiento y copias

[Volver a la guía](README.md)

## Consultar el espacio y verificar un original

1. Activa el modo administrador y abre **Centro de control → Almacenamiento** en el portal.
2. Consulta los originales exclusivos de cada aplicación, los compartidos y las vistas previas. Un original utilizado por Photos y Documents se registra una sola vez. Las fotos de recetas aparecen aparte porque se guardan en la base de datos. En **Originales más grandes de Photos** aparecen hasta 20 resultados. Pulsa un nombre para abrirlo.
3. Usa **Verificar SHA-256** para comprobar un original. Si falta o difiere del registrado, consulta a quien administra la biblioteca para recuperar una copia.

## Recuperar archivos de Papelera

Desde **Almacenamiento**, pulsa **Abrir Papelera**. Abre un archivo y pulsa **Restaurar**, o selecciona varios y usa **Restaurar selección**.

**Quitar del catálogo** elimina la entrada del catálogo. Los bytes se conservan y pasan a figurar como originales sin vínculo. Restaura desde Papelera mientras la entrada siga allí.

## Inventario, exportación y respaldos

La administración puede inspeccionar desde la consola los originales y derivados sin vínculo y comprobar la integridad de toda la biblioteca. **Almacenamiento** muestra los originales registrados que quedaron sin vínculo. El total del inventario corresponde a los archivos registrados y las vistas previas medidas.

En **Centro de control → Respaldos** puedes consultar el alcance de cada copia. Guarda la exportación portable en otro disco o volumen privado. Conserva los originales, la organización, los documentos y los datos de Home. Para recuperar toda la instalación, incluidas las cuentas, usa una copia coordinada de PostgreSQL y del volumen multimedia. [Guía técnica de exportación, respaldo y restauración](../backup.md).
