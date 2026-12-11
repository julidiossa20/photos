# Fase 11 · Biblioteca familiar compartida

## Alcance

Versión objetivo `v1.1.0`. La validación integral de la fase 10 y las correcciones acumuladas siguen diferidas.

| Acción en la biblioteca familiar                  | Administrador | Colaborador | Lector |
| ------------------------------------------------- | ------------- | ----------- | ------ |
| Consultar y descargar contenido autorizado        | Sí            | Sí          | Sí     |
| Importar, editar y organizar contenido autorizado | Sí            | Sí          | —      |
| Gestionar accesos, Papelera y copias completas    | Sí            | —           | —      |

Cada biblioteca privada conserva su identificador y rutas de almacenamiento. La migración registra esos ámbitos, crea una familiar vacía y asigna su administración inicial a la cuenta administradora. Las demás cuentas entran al aceptar una invitación. El selector mantiene el ámbito activo por pestaña y lo muestra antes de importar.

La API familiar usa vistas PostgreSQL con contexto transaccional. Filtra los datos antes de servirlos o contarlos. Cada foto requiere cumplir su restricción propia y la de todos sus álbumes manuales restringidos. Solo la administración cambia esos permisos. La restricción de un álbum inteligente protege su colección y reglas. Sus coincidencias conservan la autorización de cada foto.

Compartir requiere selección y confirmación de la cuenta propietaria. Los bytes se enlazan dentro del mismo volumen y se deduplican por SHA-256 en la familiar. El catálogo registra quién importó o modificó. Revocar retira permisos, cancela trabajos pendientes y se comprueba en las nuevas solicitudes con la sesión existente. El respaldo coordinado conserva las membresías y los permisos.

## Validación focalizada

- Dos casos con PostgreSQL 18 verificaron la migración de un catálogo previo, separación de ámbitos, roles, permisos acumulativos, álbumes inteligentes restringidos, enlaces directos, conteos, autoría, importación familiar, exportación administrativa y revocación de trabajos.
- Chromium comprobó el selector, la confirmación de una foto privada compartida, su aparición en la galería familiar y el destino visible antes de importar.
- Pasaron formato, comprobación de tipos y compilación. Vite mantiene el aviso registrado en F05-004.

## Seguimiento

Consulta la [guía de Biblioteca familiar](../user-guide/family.md) y el [seguimiento de la fase](progress.md).
