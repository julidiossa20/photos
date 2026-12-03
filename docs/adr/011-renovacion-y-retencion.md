# Coordinación de renovación y retención de sesiones

**Estado** — Aceptado.

## Contexto

Varias pestañas y una respuesta perdida pueden intentar reutilizar un refresh token consumido. PostgreSQL conserva los hashes de tokens para detectar ese caso y revocar la sesión. Las sesiones vencidas necesitan una política de retención.

## Decisión

Usar Web Locks y una concesión temporal con IndexedDB como alternativa entre pestañas. Conservar un indicador web sin credenciales y retirar el token Android del almacenamiento seguro antes de la rotación. Si la red deja un resultado incierto, el cliente intenta revocar y solicita otro inicio. El servidor preserva rotación, revocación y detección de reutilización. Retener sesiones hasta siete días después de su vencimiento y depurar con un comando explícito.

## Alternativas consideradas

Dar un periodo de gracia a tokens consumidos, repetir solicitudes ambiguas o introducir un servicio de coordinación. Los dos primeros reducen las garantías frente a reutilización y el tercero excede el despliegue actual.

## Consecuencias

Las recuperaciones inciertas pueden requerir credenciales otra vez. Si el almacenamiento web está inaccesible, el cliente limita la recuperación y el servidor conserva la revocación. La depuración periódica usa el mecanismo operativo del anfitrión.
