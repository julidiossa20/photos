# ADR 025 · Cartografía y geocodificación

## Decisión

MapLibre GL JS dibuja el mapa web con un worker servido desde Photos. Natural Earth aporta límites y nombres de países y ciudades locales. OpenFreeMap es la opción recomendada para calles, barrios y edificios cuando la administración lo autoriza. Los estilos Calles, Claro y Oscuro corresponden a Liberty, Positron y Dark. Photos conserva las atribuciones. [Licencia de MapLibre](https://github.com/maplibre/maplibre-gl-js/blob/main/LICENSE.txt) · [Guía de OpenFreeMap](https://openfreemap.org/quick_start/) · [Licencia y atribución de OpenStreetMap](https://www.openstreetmap.org/copyright)

La instancia pública de OpenFreeMap ofrece visualización gratuita sin clave y sin garantía de disponibilidad. Photos solicita recursos interactivos mediante rutas del mismo origen con una lista cerrada y sin redirecciones. El operador externo puede observar las teselas regionales consultadas y la dirección del servidor. Photos conserva la política de contenido web vigente y no cambia la configuración de Nginx. [Condiciones](https://openfreemap.org/tos/) · [Privacidad](https://openfreemap.org/privacy/)

El reconocimiento local está disponible de entrada. Usa los polígonos de país Natural Earth 1:110m (v5.1.2) y los puntos de ciudades 1:50m del buscador. Solo propone una ciudad del mismo país a un máximo de 25 km y la muestra como «Cerca de…». Los límites son generalizados. En la costa, fronteras o islas pequeñas la cobertura puede fallar. La ciudad cercana queda fuera del campo de municipio. El visor reconoce al consultar un recuerdo autorizado y el trabajador guarda los resultados para la jerarquía y la búsqueda. Desactivar el reconocimiento detiene los nuevos trabajos locales y conserva los nombres guardados. [Países](https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/) · [Ciudades](https://www.naturalearthdata.com/downloads/50m-cultural-vectors/50m-populated-places/) · [Dominio público](https://www.naturalearthdata.com/about/terms-of-use/)

Para resolución detallada, Photon privado conserva un consentimiento independiente. Las coordenadas redondeadas y las búsquedas de direcciones se envían al servicio autorizado. El caché dura 30 días y el trabajador reintenta fallos transitorios. La comprobación de conexión usa una coordenada fija de Medellín. El catálogo conserva el origen de cada resultado. [API de Photon](https://github.com/komoot/photon/blob/master/docs/api-v1.md)

### Configurar Photon privado

1. Instala Java 21 o posterior en un equipo que pueda ejecutar el proceso. Descarga el JAR publicado de Photon y el índice **de la misma versión**. Empieza por el extracto del país si está disponible para tus recuerdos. El tamaño y la RAM dependen del extracto. Para el planeta completo, Photon indica unos 95 GB de disco SSD y recomienda al menos 64 GB de RAM. Reserva espacio adicional para descargar y extraer el índice. [Instalación](https://github.com/komoot/photon#installation) · [Extractos](https://download1.graphhopper.com/public/)
2. Extrae el directorio `photon_data` y ejecuta `java -jar photon.jar serve` desde su directorio padre, con el nombre real del JAR. Mantén el puerto privado y verifica `/reverse?lat=6.25&lon=-75.57&limit=1` desde la red de Photos. [Manual de ejecución](https://github.com/komoot/photon#setting-photon-up-with-the-release-binaries-and-extracts)
3. En el entorno de ejecución de los servicios **API y trabajador** define `PHOTOS_PHOTON_URL=http://photon.interno:2322`, sustituyendo host y puerto por el origen privado accesible desde ambos. Si se usa Compose, pasar la variable a ambos servicios mediante la configuración local del propietario. Cargarla solo en el archivo `.env` de Compose no la pasa a los contenedores. Reinicia esos servicios con su entorno actualizado.
4. En modo Administrador, abre **Lugares → Mapas y ubicaciones → Configuración avanzada**. Autoriza el servicio de direcciones y guarda. Vuelve a abrir la configuración, pulsa **Comprobar conexión de direcciones** y, si figura disponible, pulsa **Resolver ubicaciones pendientes** para procesar recuerdos anteriores.

Se evaluó Nominatim privado, que necesita gestionar una base y la importación de datos de OpenStreetMap. Natural Earth cubre el uso aproximado con los recursos de Photos. Para direcciones se conserva una sola integración con Photon y se recomiendan extractos cuando estén disponibles. Las instancias públicas de demostración quedan fuera del procesamiento. [Requisitos de Nominatim](https://nominatim.org/release-docs/latest/admin/Installation/) · [Política del servicio público](https://operations.osmfoundation.org/policies/nominatim/) · [Condiciones de la demostración de Photon](https://github.com/komoot/photon#demo-server)

## Consecuencias

PostgreSQL calcula agrupaciones y límites sobre la biblioteca filtrada. Las etiquetas geográficas se exportan como un campo opcional del catálogo portable, junto al historial y sin trasladar la configuración ni el permiso para salir a Internet. Un cambio de coordenadas invalida el nombre anterior para las lecturas. El catálogo y su cartografía local siguen disponibles durante fallos del proveedor. MapLibre se carga al abrir el mapa. El alcance conserva PostgreSQL y el trabajador existentes.

La carga detallada empieza con el mapa local y comprueba estilo y documento de teselas antes de cambiarlo. Un fallo puntual de fuentes, iconos o teselas conserva el estilo detallado y permite reintentar. El proxy mantiene los destinos publicados de estilos, teselas, fuentes y sprites del único origen permitido.

El mapa conserva la instancia, el encuadre, el zoom y los marcadores al cambiar de apariencia. Usa los nombres en español de las teselas cuando están disponibles y conserva el nombre local en los demás casos. Los límites administrativos se trazan con los niveles de la tesela. Los barrios y las localidades rurales se muestran con sus nombres cartográficos sin inferir su categoría administrativa. [Esquema de OpenMapTiles](https://openmaptiles.org/docs/schema/)

## Propuesta · mapa unificado (pendiente de aprobación)

Estado: propuesta documentada. No hay código nuevo ni un proveedor adicional hasta que se apruebe.

### Situación actual revisada

- `MapCanvas.tsx` carga MapLibre a demanda y lo usan **Lugares** (`PlacesPage.tsx`) y la ubicación del visor (`ViewerLocation.tsx`). `map-style.ts` alterna el estilo local Natural Earth con Liberty, Positron y Dark de OpenFreeMap.
- `map-providers.ts` y `map-routes.ts` sirven los recursos de OpenFreeMap por el mismo origen con lista cerrada. `/maps/search` ya consulta Photon, pero solo con `PHOTOS_PHOTON_URL` y el consentimiento activos. `geocoding.ts` y el trabajador usan la misma URL para la resolución inversa en segundo plano. `local-geocoder.ts` ofrece país y «Cerca de…» sin red.
- La edición de coordenadas (`SingleMetadataEditor.tsx`, `MetadataEditor.tsx`) solo acepta latitud y longitud escritas. La persona tiene que buscarlas fuera de Photos.

### Decisión propuesta

1. **Mapa principal:** MapLibre con los estilos de OpenFreeMap como opción predeterminada cuando la administración autoriza el acceso externo. No requiere clave ni cuenta ni tiene coste, pero no garantiza disponibilidad.
2. **Respaldo:** Natural Earth se mantiene solo como capa simplificada interna para trabajar sin conexión o cuando OpenFreeMap falla. No se amplía.
3. **Búsqueda manual:** separar en la configuración dos permisos de Photon: **búsqueda manual** y **resolución automática**. La búsqueda manual puede apuntar a la instancia pública `photon.komoot.io`, que sus autores permiten para búsquedas «muy ocasionales» y sin garantía de disponibilidad. La resolución automática y **Resolver ubicaciones pendientes** exigen una instancia privada y nunca usan la pública. [Condiciones de la demostración](https://github.com/komoot/photon#demo-server)
4. **Instancia privada posterior:** Photon con extractos regionales (Colombia, España y los países con fotos) de GraphHopper en un equipo con recursos. No se instala una base mundial en el Samsung (unos 95 GB y 64 GB de RAM recomendados).
5. **Descartado:** endpoints no oficiales de Google Maps o cualquier mecanismo que evite sus claves o licencias, y el procesamiento masivo contra servicios públicos de demostración.

### Privacidad y límites

- Solo el texto buscado (máximo 120 caracteres) o una coordenada redondeada sale del servidor, siempre desde la API y nunca desde el navegador. No se envían fotografías, identificadores, nombres de archivo ni metadatos.
- La búsqueda se hace al pulsar o con espera tras escribir (al menos 400 ms), con el límite actual de 20 peticiones por ventana de `/maps/search`. La resolución inversa conserva su caché de 30 días.
- Se conservan las atribuciones de OpenStreetMap, OpenFreeMap y Photon en el mapa y en los resultados.
- La cobertura de barrios, veredas, calles y direcciones depende de lo que exista en OpenStreetMap. En zonas rurales de Colombia puede faltar; el mapa permite marcar el punto a mano.

### Experiencia prevista

Un componente reutilizable `LocationPicker` combina `PlaceSearch` y `MapCanvas`: buscar un lugar, ver los resultados en el mapa, elegir uno y confirmar. También permite pulsar o arrastrar un marcador cuando el lugar no aparece. Se usaría en **Lugares**, en la edición individual y masiva de fotos y en **Organizar → Sin ubicación**. Mantiene los temas claro y oscuro y una disposición a pantalla completa en móvil. Las coordenadas escritas siguen disponibles como opción avanzada.

### Decisión pendiente

- Aprobar o no el uso de la instancia pública de Photon para búsquedas manuales, o esperar a una instancia privada.
- Elegir dónde alojar Photon privado y qué extractos incluir.
- Confirmar si OpenFreeMap pasa a ser la opción predeterminada o sigue exigiendo autorización explícita.
