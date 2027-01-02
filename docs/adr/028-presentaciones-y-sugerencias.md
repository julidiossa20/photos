# 028 · Presentaciones y sugerencias de organización

Estado propuesto para revisión.

La selección cotidiana pasa por la vista de medios de la identidad efectiva. La configuración pertenece a la biblioteca. Una presentación especial guarda los identificadores aprobados y su orden en una sola fila. Requiere confirmación al activarse o cambiar. Los criterios solo generan candidatas. La API calcula la hora local del evento, ordena por prioridad descendente e identificador y excluye elementos de la papelera, archivados, aportaciones sin publicar y derivados pendientes.

La ruta de vista previa excepcional vuelve a resolver la selección vigente en cada petición. Lee exclusivamente el derivado de reproducción del propietario autenticado en ese contexto. No reutiliza el permiso para el original ni para otras rutas. El cliente libera la URL de objeto al cambiar de foto y al ocultar la presentación. Las sesiones ya abiertas vuelven a consultar la selección al recuperar el foco o cambiar de minuto. Revocar una presentación impide nuevas solicitudes. Una imagen que ya se mostró puede haberse guardado en el dispositivo del espectador.

El procesador calcula la varianza del laplaciano y la fracción de tonos no saturados sobre 96 × 96 píxeles. En huecos libres, reserva una miniatura anterior con bloqueo de fila y reintento diferido. Una medición fallida conserva el estado disponible de la vista previa. La consulta de sugerencias limita cada lote a 200 elementos. Compara vecinos en el orden de la huella, la huella invertida y el tiempo de captura. Es una búsqueda aproximada. Puede omitir pares entre páginas o fotos con cambios importantes de encuadre.

La migración `Presentations1760000048000` añade la configuración, las revisiones, las mediciones y el índice de trabajos pendientes. Requiere un bloqueo de esquema sobre la cola. Antes de actualizar una instancia con datos, revisar el tamaño de la cola y la copia de seguridad. Aplicar primero la migración y los permisos del rol, y después actualizar el servidor y el procesador. La reversión elimina las configuraciones, mediciones y decisiones de revisión. Proteger estos datos antes de revertir. No se modifican los originales.
