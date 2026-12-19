# Fase 13 · Home

## Estado

Desarrollo autorizado después de Photos v1.0.0. El hogar compartido, su interfaz y su integración con Authentication quedaron incorporados al monorepo. La revisión funcional de extremo a extremo corresponde a la intervención de validación.

## Funcionalidades desarrolladas

- Panel del hogar con comidas, compras, facturas, gastos, ingresos, saldo, presupuestos y metas a partir de PostgreSQL.
- Recetas con ingredientes, raciones, preparación, notas, categorías, etiquetas y favoritos. Planificación de comidas con vistas diaria, semanal y mensual, cambio de fecha, copias por rango y selección de receta.
- Compras manuales y generadas desde ingredientes planificados, con listas reutilizables, cantidades compatibles y distinción entre pendientes y comprados.
- Movimientos económicos, categorías, búsqueda, filtros, edición, anulación, resúmenes por mes, distribución y CSV.
- Facturas, vencimientos, pago idempotente y vencimiento siguiente mensual, trimestral o anual. Presupuestos mensuales y metas con aportaciones separadas del saldo.
- Calendario doméstico con menús, facturas, eventos y objetivos. Vínculos a documentos e imágenes que conservan las reglas de acceso de su aplicación de origen.

## Contratos e infraestructura

| Ruta                                                            | Uso                                                                                                                             |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/home?month=AAAA-MM-01`                             | Datos del periodo y resúmenes. `q` filtra el historial de movimientos.                                                          |
| `POST /api/v1/home/{grupo}` y `PATCH /api/v1/home/{grupo}/{id}` | Crear y editar recetas, menús, listas, compras, categorías, movimientos, facturas, presupuestos, metas, aportaciones y eventos. |
| `DELETE /api/v1/home/{grupo}/{id}`                              | Retirada lógica. Los movimientos vinculados a pagos se conservan.                                                               |
| `POST /api/v1/home/bills/{id}/pay`                              | Registra el pago, su gasto y, cuando corresponda, el siguiente vencimiento.                                                     |
| `POST /api/v1/home/meals/copy`                                  | Copia planificación dentro de un intervalo de hasta 32 días.                                                                    |
| `POST /api/v1/home/shopping_lists/{id}/from-meals` y `.../copy` | Genera compras o duplica la lista.                                                                                              |
| `GET /api/v1/home/ledger.csv` y `PATCH /api/v1/home/settings`   | Exporta movimientos y configura la moneda en modo Administrador.                                                                |

`apps/home-api` se ejecuta en el servidor Express común. `apps/home-web` compila en Vite y llega al navegador desde `/home/`. La migración `1760000033000` crea el esquema `home` e índices de las consultas principales. La copia coordinada incorpora estas tablas junto con el resto de la instalación. [ADR 027](../adr/027-authentication-y-home.md) · [Guía de Home](../user-guide/home.md)

## Límites y validación posterior

La moneda se configura antes de guardar importes. La recurrencia prepara el siguiente vencimiento al registrar el pago de una factura; un pago repetido responde con un aviso controlado y **Corregir pago** revierte el gasto y el sucesor recurrente con confirmación. La vista semanal muestra los siete días completos aunque cruce de un mes al siguiente: la navegación usa semanas de lunes a domingo con rangos explícitos `from`/`to` hacia la API, y el panel del hogar ancla menús y eventos en el día actual con independencia del periodo consultado. Los listados largos, incluido el historial de cada elemento, ofrecen **Cargar más**. Los informes y el CSV se generan a partir de los movimientos persistidos. Los vínculos a garantías, pólizas y contratos se guardan desde una factura o un movimiento; Home carece de un catálogo independiente de esos expedientes.

El entorno aislado reprodujo dos fallos en la carga inicial. Nginx respondía con una redirección a la ruta de la API con barra final y PostgreSQL devolvía `42P18` en consultas con parámetros reservados sin uso. Las diez secciones se comprobaron con Chromium, tanto en Vite como en Docker. Los ensayos sintéticos comprobaron pagos simultáneos, reversión y pago posterior, recurrencia a fin de mes, compras regeneradas, retiros concurrentes, calendario entre meses y referencias documentales autorizadas. [Validaciones pendientes](pending-fixes.md#authentication-y-home)
