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

## Seguimiento

La [tabla de progreso](progress.md) registra la revisión y aprobación. Las verificaciones ampliadas figuran en [Correcciones diferidas](pending-fixes.md).
