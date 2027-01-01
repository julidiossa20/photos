# 031 · Entrada directa al inicio de sesión y retorno seguro

Estado propuesto para revisión.

## Contexto

La raíz de Photos mostraba una página pública intermedia («Tu espacio personal») con **Crear cuenta** e **Iniciar sesión**. Documents y Home enviaban a `/auth/` sin recordar la página pedida, y el portal mostraba un formulario genérico. Una persona que abría el enlace de un documento sin sesión tenía que volver a buscarlo después de entrar.

## Decisión

**Sin página intermedia.** La raíz de Photos redirige a `/library` dentro de la guardia de sesión. Sin sesión, Photos, Documents y Home sustituyen la URL por `/auth/?return=<ruta>`; `/login` y `/register` de Photos web redirigen al mismo portal. Android conserva su formulario propio en `/login` porque no sirve `/auth/`.

**Retorno validado.** `safeReturnPath` en `@photos/shared` acepta solo rutas relativas o URL del mismo origen (http/https, sin credenciales) cuyo camino normalizado empiece por `/library`, `/dashboard`, `/help`, `/profile`, `/documents`, `/home` o `/auth`. Rechaza `//`, barras invertidas, caracteres de control, otros esquemas (`javascript:`, `data:`), orígenes ajenos, `/api` y recorridos `..`. El portal solo sigue el retorno si la cuenta tiene la aplicación asignada; si no, muestra el selector. Una marca en `sessionStorage` impide repetir el mismo retorno en diez segundos y evita bucles. El retorno no pasa por la API: la autorización sigue en el servidor.

**Un formulario con identidad por aplicación.** `AccessForm` en `apps/auth-web` recibe la identidad (nombre, título, icono, imagen) de Photos, Documents, Home o el portal según el retorno. En escritorio combina imagen y formulario; en móvil muestra primero el formulario y oculta la imagen. Reutiliza las portadas locales de `apps/auth-web/public/covers`.

**Seguridad y registro sin cambios.** Se mantienen las cookies, CSRF, límites de intentos y duración de sesión. La solicitud de acceso sigue siendo secundaria y requiere aprobación; el administrador inicial se confirma con el mismo formulario. La recuperación sigue siendo la contraseña temporal asignada por administración.

## Consecuencias

No hay migraciones ni cambios de API. Los enlaces antiguos a `/` de Photos siguen funcionando. Un retorno no válido se ignora sin error. Añadir una ruta pública nueva a una aplicación requiere ampliar la lista de prefijos de `safeReturnPath`. [Guía de acceso](../user-guide/authentication.md) · [ADR 027](027-authentication-y-home.md)
