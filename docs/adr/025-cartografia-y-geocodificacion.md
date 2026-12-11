# ADR 025 · Cartografía y geocodificación

## Decisión

MapLibre GL JS dibuja el mapa web con un worker servido desde Photos. Natural Earth aporta límites virtuales locales. OpenFreeMap aporta calles, barrios y edificios cuando la administración lo autoriza. Los estilos Calles, Claro y Oscuro corresponden a Liberty, Positron y Dark. El proyecto conserva las atribuciones del mapa. [Licencia de MapLibre](https://github.com/maplibre/maplibre-gl-js/blob/main/LICENSE.txt) · [Guía de OpenFreeMap](https://openfreemap.org/quick_start/) · [Licencia y atribución de OpenStreetMap](https://www.openstreetmap.org/copyright)

La instancia pública de OpenFreeMap ofrece visualización gratuita sin clave y sin garantía de disponibilidad. Photos solicita recursos interactivos mediante rutas del mismo origen con una lista cerrada y sin redirecciones. El operador externo puede observar las teselas regionales consultadas y la dirección del servidor. Photos conserva la política de contenido web vigente y no cambia la configuración de Nginx. [Condiciones](https://openfreemap.org/tos/) · [Privacidad](https://openfreemap.org/privacy/)

La resolución de nombres admite Photon privado bajo un permiso independiente. El propietario proporciona el origen mediante `PHOTOS_PHOTON_URL` en la API y el trabajador multimedia. La instancia de demostración queda fuera del procesamiento automático. Las coordenadas redondeadas y las búsquedas explícitas de direcciones se envían únicamente al proveedor autorizado. El caché local dura 30 días y el trabajador reintenta fallos transitorios. Los nombres se muestran como aproximados. [API de Photon](https://github.com/komoot/photon/blob/master/docs/api-v1.md) · [Condiciones de la demostración](https://github.com/komoot/photon#photon)

## Consecuencias

PostgreSQL calcula agrupaciones y límites sobre la biblioteca filtrada. Las etiquetas geográficas se exportan como un campo opcional del catálogo portable, junto al historial y sin trasladar la configuración ni el permiso para salir a Internet. Un cambio de coordenadas invalida el nombre anterior para las lecturas. El catálogo y su cartografía local siguen disponibles durante fallos del proveedor. MapLibre se carga al abrir el mapa. El alcance conserva PostgreSQL y el trabajador existentes.
