# Visión de Photos

Photos es una biblioteca personal y autohospedada para importar, conservar, organizar, encontrar y recuperar fotografías y vídeos. La biblioteca debe funcionar con archivos sueltos y con exportaciones de Google Fotos. Web y Android comparten la interfaz React y consumen la misma API.

El usuario conserva los originales y puede recuperar su biblioteca con un respaldo del catálogo y los archivos privados. La búsqueda y el procesamiento empiezan en el servidor propio. El despliegue doméstico usará Docker Compose, con almacenamiento configurable e independiente del hardware.

El repositorio ya ofrece cuentas, sesiones, panel privado y perfil. Las capacidades multimedia se incorporan según el [roadmap](roadmap.md). El acceso público y la sincronización automática desde Android tienen etapas propias.

## Biblioteca familiar compartida

La siguiente etapa contempla una biblioteca familiar común, cuentas individuales identificadas por correo y un administrador principal. El administrador podrá conceder y revocar acceso a contenido y a álbumes. Algunos álbumes podrán ser visibles para toda la familia y otros requerirán autorización explícita. Los permisos de subida, edición y colaboración se definirán en esa etapa.

La identidad de la cuenta identifica quién actúa. La biblioteca identifica dónde se conserva el contenido. La procedencia identifica cómo llegó cada aparición de un archivo. Los permisos determinan quién puede consultar o modificar cada recurso. El backend aplicará esos permisos también a miniaturas, datos de ubicación, resultados de búsqueda, descargas y exportaciones.

En la etapa actual, catálogo, almacenamiento, deduplicación, álbumes, búsqueda y exportaciones conservan el aislamiento por propietario. La futura [evolución del modelo](roadmap.md#biblioteca-familiar-compartida) requiere un diseño y una migración aprobados.
