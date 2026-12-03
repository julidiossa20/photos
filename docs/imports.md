# Importación multimedia

## Google Takeout

Se admitirán ZIP con ZIP64, carpetas y exportaciones en varias partes. El inventario previo y el modo de simulación mostrarán asociaciones, faltantes, conflictos y tamaños antes de escribir en la biblioteca.

El estudio encontró `Takeout/Google Fotos/`, con un espacio de no separación `U+00A0`, y el patrón `<nombre completo con extensión>.supplemental-metadata.json`. Conservar la ruta exacta y usar normalización Unicode solo para comparar candidatos. Empezar por el nombre completo en la misma carpeta y corroborar `title`. Evaluar variantes o coincidencias entre partes únicamente cuando haya evidencia suficiente. Registrar las asociaciones ambiguas y los JSON huérfanos para conciliación. Los medios sin JSON pueden conservar sus metadatos embebidos.

Las carpetas anuales sirven para el contexto cronológico. Las demás se conservan como agrupaciones de origen. Crear un álbum requiere evidencia o confirmación. Respetar `archived` cuando esté presente y conservar los bytes exactos de los JSON originales. Los [metadatos normalizados](metadata.md) describen cómo resolver candidatos y ausencias.

## Reanudación y seguridad

- Registrar el lote, la identidad de cada parte, el identificador de entrada y su ruta de origen. Registrar estados de entradas, progreso y resultado para retomar el trabajo pendiente. La cancelación debe preservar las entradas confirmadas.
- Reutilizar el [flujo de publicación y reconciliación](storage.md#deduplicación-y-recuperación). Una repetición de la misma entrada debe conservar una sola aparición de origen. Si se agrega otra parte, reevaluar los huérfanos y ambiguos.
- Tratar el archivo comprimido como entrada no confiable. Rechazar rutas absolutas, segmentos de escape, enlaces y colisiones. Limitar entradas, bytes descomprimidos reales y proporción de compresión. Validar tamaños e integridad mientras se leen los flujos. Los nombres de entrada quedan fuera de las rutas físicas de escritura.
- Proteger por propietario los lotes, informes y sus archivos. Evitar PII, coordenadas, URL de origen y rutas internas en logs. Usar material sintético para las pruebas. Un ensayo manual con archivos personales requiere una ubicación privada y un entorno aislado.

La fase 4 evaluará una biblioteca ZIP con lectura incremental y compatibilidad ZIP64, mediante fixtures que cubran exportaciones partidas y entradas inválidas. Después, una simulación privada podrá contrastar el inventario real de 429 originales y sus 429 asociaciones. Una importación completa de archivos personales requiere autorización y almacenamiento de prueba independiente.

La fase 5 reutilizará el mismo motor y contrato para archivos sueltos. Diseñará la subida por flujo con límites configurables por ruta y coordinación con el proxy. El límite actual del parser JSON de Express sigue aplicando a las rutas existentes. La estrategia de reanudación evaluará el transporte disponible y los tamaños reales.
