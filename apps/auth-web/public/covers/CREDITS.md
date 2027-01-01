# Créditos de las portadas

El portal usa miniaturas conservadas localmente. Las tarjetas y el inicio de sesión recortan las imágenes al encuadre disponible; el inicio de sesión las oculta en móvil.

Para sustituir una portada, guarda una foto propia con el mismo nombre en `apps/auth-web/public/covers/` (unos 960 × 640 px, menos de 150 KB) y actualiza este archivo. Si añades versiones WebP o AVIF, declara cada fuente y su `srcset` en `accessIdentity.ts` y `AccessForm.tsx`, conserva el JPEG como respaldo y mantén `loading="lazy"`, `width` y `height` para evitar saltos.

- Photos. Andre Hunter, _Family standing by lake_, CC0 1.0. [Imagen y licencia](https://commons.wikimedia.org/wiki/File:Family_standing_by_lake_%28Unsplash%29.jpg).
- Documents. Shixart1985, _Collection of colorful binders on a shelf for storing documents in an office setting_, licencia CC BY 2.0. [Imagen y licencia](https://commons.wikimedia.org/wiki/File:Collection_of_colorful_binders_on_a_shelf_for_storing_documents_in_an_office_setting.jpg).
- Home. Shixart1985, _Dining area with wooden table and bookshelves in a simple modern home setting_, licencia CC BY 2.0. [Imagen y licencia](https://commons.wikimedia.org/wiki/File:Dining_area_with_wooden_table_and_bookshelves_in_a_simple_modern_home_setting.jpg).
