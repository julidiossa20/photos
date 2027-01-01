# 034 · Photos por defecto en el perfil personal de administración

Estado aceptado por el usuario.

## Contexto

Una cuenta administradora tiene dos modos: **Modo Administrador** (todas las aplicaciones y la gestión) y **Mi perfil** (uso personal). `allowedApplications` daba Photos por defecto solo a los miembros (`member`); el perfil de administración (`profile`) necesitaba una fila explícita en `application_access`. Tras la configuración inicial, el administrador veía «Esta aplicación no está disponible para esta cuenta» hasta activar el modo Administrador.

## Decisión

El perfil personal de administración recibe Photos por defecto con el mismo mecanismo que los miembros: se calcula en `allowedApplications` cuando no hay fila en `application_access`, y una fila con `enabled = false` lo sigue retirando. La lista **Cuentas y aplicaciones** del Centro de control aplica la misma regla. Documents y Home siguen necesitando una asignación explícita, y el rol efectivo en Photos fuera del modo Administrador sigue siendo el de lectura.

El portal conserva **Activar modo Administrador** cuando el perfil no tiene ninguna aplicación (por ejemplo, si se retiró Photos).

## Consecuencias

- Sin migración: el valor por defecto se calcula al leer, por lo que alcanza también a los administradores existentes sin filas, y no se inserta ni se borra ningún dato.
- El perfil de administración obtiene en Photos exactamente los permisos de un miembro; no cambia ningún otro permiso.
- Para quitar Photos del perfil personal basta con desmarcarlo en su ficha, igual que con cualquier cuenta.
