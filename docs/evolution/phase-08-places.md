# Fase 08 · Lugares y mapas

## Alcance

Versión objetivo `v0.9.0`. Lugares agrupa en PostgreSQL las fotos activas con coordenadas del propietario. Cada grupo abre la misma zona en la galería. El visor enlaza al mapa y reutiliza el editor del catálogo para corregir o quitar la ubicación.

**Lugares → buscar una ciudad o país → elegir un grupo → ver las fotos.** [Guía de Lugares](../user-guide/places.md).

## Cartografía y privacidad

| Alternativa                                | Decisión                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cartografía y buscador incluidos en Photos | Límites mundiales 1:110m y ciudades 1:50m de Natural Earth, sin consultas en tiempo de uso. [Países](https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/) · [Ciudades](https://www.naturalearthdata.com/downloads/50m-cultural-vectors/50m-populated-places/) · [Dominio público](https://www.naturalearthdata.com/about/terms-of-use/) |
| Teselas y geocodificación externas         | Darían detalle adicional e implicarían enviar zonas consultadas o términos a otro operador. [Teselas de OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/) · [Nominatim](https://operations.osmfoundation.org/policies/nominatim/)                                                                                                                         |
| Servicio cartográfico autohospedado        | Daría más detalle a cambio de mantener datos y servicios adicionales.                                                                                                                                                                                                                                                                                                        |

El recurso incluido se derivó de Natural Earth Vector `v5.1.2`, proyectado en latitud y longitud con nombres en español cuando están disponibles. El mapa base es mundial y la búsqueda cubre el catálogo local de países y ciudades. La agrupación reutiliza el GPS del catálogo y la edición conserva los bytes de los originales.

## Validación focalizada

- PostgreSQL 18 y Supertest comprobaron límites de coordenadas, coincidencia entre grupos y galería, corrección y retirada, aislamiento y conservación de los bytes del original.
- Dos pruebas de interfaz comprobaron la búsqueda, los grupos, el zoom y la precarga de coordenadas en el editor.
- Chromium comprobó el mapa de la compilación con una biblioteca sintética, zoom, arrastre, ambos temas, ancho móvil y cero solicitudes externas.
- Biome, `npm run typecheck` y `npm run build` completados. El aviso de tamaño del paquete principal sigue registrado en F05-004.

## Ampliación en la consolidación 00–11

Lugares usa MapLibre con desplazamiento continuo, zoom, orientación y pantalla completa. El servidor agrupa por región visible con fecha, tipo y carpeta. La galería lateral o inferior abre el visor con retorno a la misma región. La clasificación virtual usa los niveles administrativos disponibles. El modo Administrador puede consultar las coincidencias de todas las carpetas. Mi perfil usa el alcance efectivo de la sesión.

El [ADR 025](../adr/025-cartografia-y-geocodificacion.md) registra proveedores, límites y permisos. OpenFreeMap y Photon se autorizan por separado. El trabajador guarda nombres aproximados y reanuda el procesamiento. Las ediciones y la recuperación del GPS original conservan el archivo y generan historial.

### Evidencia de la ampliación

Chromium probó el desplazamiento y el zoom con teselas vectoriales reales en Antioquia, la galería sincronizada, la edición de coordenadas y el regreso al mismo punto. La cuenta de prueba de un miembro vio cinco recuerdos de Colombia y quedaron fuera los de España y Francia. La prueba también verificó que el navegador no contacta directamente al proveedor de teselas. [Escritorio](../evidence/phase-08/lugares-medellin.png) · [Móvil](../evidence/phase-08/lugares-antioquia-movil.png)

Los datos sintéticos se agruparon en cinco recuerdos en Antioquia. Una consulta más cercana a Medellín separó un grupo de dos y un recuerdo individual. Al acercarse a una zona más pequeña quedó un marcador individual.

El servicio de direcciones se verificó con una instancia de pruebas que responde con el contrato de Photon. El proveedor privado de una instalación se valida cuando el propietario lo configure y autorice.

## Puesta en funcionamiento

- Los logs de PostgreSQL 18.7 identificaron `42703` por la columna `automatic_since` ausente en una base con la primera migración registrada. Se reprodujo el HTTP 500 con una base sintética equivalente. La nueva migración conserva las preferencias y permite guardar y recargar con el rol `photos_app`.
- Chromium verificó Países y ciudades en el mapa básico. Con OpenFreeMap autorizado, el recorrido Colombia → Antioquia → Medellín → calles comprobó las etiquetas y edificios renderizados, teselas, fuentes, sprites, miniaturas y los temas claro y oscuro. Un miembro vio únicamente sus cinco recuerdos autorizados.
- Un fallo simulado del estilo mostró el mapa básico con reintento. Un fallo de una tesela mantuvo el estilo detallado. Ambos se recuperaron sin perder la vista. Las solicitudes se sirvieron por la API de Photos.
- La prueba focalizada de PostgreSQL comprobó que el reconocimiento «Cerca de Medellín» conserva el país y deja el municipio y la dirección vacíos. También cubrió el permiso familiar, ausencia de consultas externas sin consentimiento y la resolución detallada y su caché con una respuesta de prueba de Photon. Las pruebas del reconocimiento local incluyen Madrid, París, una zona rural y alta mar.

[Activación](../evidence/phase-08/mapas-activacion.png) · [Calles de Medellín](../evidence/phase-08/medellin-calles.png) · [Tema oscuro móvil](../evidence/phase-08/mapas-antioquia-oscuro.png) · [Configurar Photon privado](../adr/025-cartografia-y-geocodificacion.md#configurar-photon-privado)

## Seguimiento

### Integridad de coordenadas GPS

- **Importación.** Antes, `geoData` de Google Fotos prevalecía sobre el GPS del archivo y `geoDataExif`. Ahora los ajustes de Photos tienen prioridad, seguidos de EXIF o QuickTime, `geoDataExif` y `geoData`. Se conservan las fuentes contradictorias. La asociación de Takeout exige coincidencia del archivo y del título, o un nombre complementario truncado compatible. Los reemplazos cruzados quedan sin asociar.
- **Normalización.** Photos valida latitud y longitud WGS84 sin invertir ejes. Respeta las referencias EXIF y lee grados decimales y sexagesimales. Lee GPS de QuickTime e ISO 6709. Acepta cero explícito en EXIF, vídeo y ajuste manual. El par 0,0 sin información adicional de Takeout se trata como marcador de ausencia. [Etiquetas GPS de ExifTool](https://exiftool.org/TagNames/GPS.html) · [Ubicación en QuickTime](https://developer.apple.com/documentation/quicktime-file-format/location_metadata)
- **Visor y agrupaciones.** El visor vincula la respuesta al identificador y a la revisión. Un marcador individual usa el GPS efectivo exacto. Los grupos muestran un contador en el centro de su celda y abren las miniaturas al seleccionar. El mapa y la galería usan los mismos límites, incluso al atravesar el antimeridiano. La proyección limita la representación polar y conserva la latitud del catálogo.
- **Nombres.** Se invalida la etiqueta cuando cambia la coordenada efectiva, incluso dentro de un mismo redondeo. La caché de Photon conserva la petición redondeada y dura 30 días. El resultado solo conserva detalle de dirección a un máximo de 100 m del punto consultado. Entre 100 m y 2 km se conservan únicamente los campos administrativos disponibles. Para distancias mayores se usa el reconocimiento local si está habilitado. Una ciudad cercana de Natural Earth no se añade como municipio.
- **Biblioteca previa.** El cambio no mueve fotografías históricas automáticamente. En modo Administrador, **Lugares → Revisar coordenadas GPS** identifica fotos con ubicación, sin ubicación, inválidas, contradictorias, manuales o pendientes. El procedimiento de mantenimiento compara los originales con SHA-256 y los JSON asociados disponibles. [Simulación y reparación por lotes](../database.md#revisar-y-reprocesar-gps)

Los fallos reproducidos de Photos afectan la prioridad de las fuentes, la respuesta anterior del visor, el centro de los grupos interpretado como foto y la vigencia de etiquetas tras cambios menores. Un GPS incorrecto escrito por la cámara, una ubicación aplicada por Google o un original sin GPS requieren revisar la evidencia de esa fotografía.

Los extractores se probaron con JPEG y MP4 sintéticos. PostgreSQL comprobó las coordenadas exactas, el antimeridiano, la restauración portable, la simulación y aplicación de un lote, la recuperación manual y el control familiar. Chromium comparó la coordenada devuelta por la API con la posición del marcador y verificó la galería contextual. [Grupo con contador](../evidence/phase-08/gps-agrupaciones.png) · [Marcador individual](../evidence/phase-08/gps-marcador.png)

La [tabla de progreso](progress.md) registra la revisión y aprobación. Las verificaciones ampliadas figuran en [Correcciones diferidas](pending-fixes.md).

## Consolidación final

Las agrupaciones recuperan la miniatura representativa, un contador y un borde de selección. Su posición representa la zona. Un marcador individual abre el visor con el GPS efectivo exacto. Los recuerdos que coinciden en el mismo punto permanecen agrupados y se pueden abrir desde la galería.

Chromium conservó la misma instancia y cámara al alternar Claro, Oscuro e Igual que Photos. Se revisaron el mapa mundial, Antioquia, los barrios de Medellín y las localidades rurales alrededor de El Peñol con teselas reales. El ensayo familiar confirmó que una miniatura sin permiso devuelve `404`. [Agrupación](../evidence/phase-08/cierre-grupos.png) · [Medellín oscuro](../evidence/phase-08/cierre-medellin-oscuro.png) · [Zona rural](../evidence/phase-08/cierre-rural.png) · [Móvil](../evidence/phase-08/cierre-movil.png)
