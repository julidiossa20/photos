# Roadmap

## Antes de abrir el registro al público

| Pendiente                    | Dependencias                                                                 | Criterio de aceptación                                                                                     |
| ---------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Verificación de correo       | Requisitos de entrega, proveedor evaluado, dominio remitente y UX de reenvío | Token de un uso con vencimiento y reenvío limitado. El servidor aplica la política a cuentas sin verificar |
| Recuperación de contraseña   | Requisitos de correo, análisis de abuso y política de revocación             | Respuesta uniforme, token de un uso con vencimiento y revocación de sesiones tras el cambio                |
| Integración de correo        | Volumen, privacidad, residencia de datos y requisitos de entrega definidos   | Envío y fallos probados, secretos separados por ambiente y trazas sin datos sensibles                      |
| Dominio y certificados HTTPS | Host, DNS, certificados y proxy TLS                                          | HTTPS válido, IP cliente revisada y registro, renovación y cierre verificados en web y Android             |

## Etapas posteriores

| Pendiente                                         | Dependencias                                          | Criterio de aceptación                                                    |
| ------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------- |
| MFA                                               | Modelo de recuperación y reglas por rol               | Alta, segundo factor, recuperación y revocación verificadas               |
| Almacenamiento de fotografías                     | Requisitos de acceso, tamaño, privacidad y retención  | Archivos autorizados, límites y borrado verificables                      |
| Funcionalidades de negocio                        | Alcance y reglas de producto definidos                | Flujos acordados con pruebas de permisos y regresión                      |
| Despliegues externos, Coolify y Cloudflare Tunnel | Entorno aprobado y estrategia operativa               | Despliegue reversible con TLS, secretos segregados y acceso revisado      |
| Publicación en Google Play y soporte iOS          | Firma, requisitos de tienda y pruebas en dispositivos | Artefactos firmados y flujos completos validados en cada plataforma       |
| Backups, monitorización y auditoría avanzada      | Política de recuperación y eventos definidos          | Restauración ensayada, alertas útiles y registros sin secretos            |
| Pruebas end-to-end                                | Entorno HTTPS de prueba y datos aislados              | Registro, login, renovación y cierre recorridos desde navegador y Android |

GitHub Actions y la depuración manual de sesiones ya están disponibles. La programación diaria de la depuración se configura al desplegar.
