---
name: security-review
description: 'Usa esta skill al revisar cambios de autenticación, permisos, datos sensibles o infraestructura expuesta.'
---

# security-review

1. Traza identidad, roles y propiedad hasta el servidor. Comprueba firma, expiración, emisor, audiencia, canal, revocación y reutilización de refresh tokens. Ante una renovación con resultado incierto, comprueba que el cliente pida iniciar sesión y que el servidor conserve la detección de reutilización.
2. Revisa atributos de cookies, CSRF, orígenes CORS, proxies de confianza, rate limits, HTTPS y redacción de logs.
3. Valida entradas y verifica parámetros SQL, salidas HTML y CSP, datos proyectados y ausencia de secretos en web y Git.
4. Verifica el almacenamiento de Android contra el puente Keystore y revisa dependencias con npm audit. Añade pruebas defensivas para regresiones y revisa docs/security.md.
