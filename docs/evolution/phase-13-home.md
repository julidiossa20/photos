# Fase 13 · Home

## Estado

Desarrollo autorizado después de Photos v1.0.0. El hogar compartido, su interfaz y su integración con Authentication quedaron incorporados al monorepo. La revisión funcional de extremo a extremo corresponde a la intervención de validación.

## Funcionalidades desarrolladas

- Panel del hogar con comidas, compras, facturas, gastos, ingresos, saldo, presupuestos y metas a partir de PostgreSQL.
- Recetas con ingredientes, raciones, preparación, notas, categorías, etiquetas y favoritos. Planificación de comidas con vistas diaria, semanal y mensual, cambio de fecha, copias por rango y selección de receta.
- Formulario de recetas con secciones plegables, ayuda contextual y foto propia opcional. La migración `1760000036000` guarda una copia JPEG reducida junto a la receta y conserva los vínculos anteriores con Photos.
- Recetas admite fracciones, unidades normalizadas, sugerencias de ingredientes y vista previa por raciones. Las unidades históricas siguen disponibles al editar y la generación de compras aplica equivalencias de peso y volumen por separado.
- Compras manuales y generadas desde ingredientes planificados, con listas reutilizables, cantidades compatibles y distinción entre pendientes y comprados.
- Movimientos económicos, categorías, búsqueda, filtros, edición, anulación, resúmenes por mes, distribución y CSV.
- Facturas puntuales y programación de servicios recurrentes con importes fijos o variables, previsiones opcionales y vencimientos materializados por periodo. Las frecuencias mensuales, bimestrales, trimestrales, cuatrimestrales, semestrales y anuales conservan los finales de mes y los años bisiestos.
- Cada periodo conserva de forma independiente recepción, emisión, vencimiento, importe real, documento y pago. Registrar una factura recibida no exige conocer el importe; el pago crea o vincula un gasto idempotente. Pausar, finalizar o editar la programación no modifica periodos históricos y la generación no depende del pago anterior.
- El historial presenta importes pagados, promedio y evolución por país y moneda, respetando la privacidad financiera y el periodo seleccionado. Las previsiones no se incorporan a gastos reales.
- Presupuestos mensuales y metas con aportaciones separadas del saldo.
- Calendario doméstico con menús, facturas, eventos y objetivos. Vínculos a documentos e imágenes que conservan las reglas de acceso de su aplicación de origen.
- Finanzas en COP y EUR a la vez, con contexto de país y moneda por registro. Cuentas manuales, transferencias con comisiones y tasa fechada, deudas con cuotas y pagos con historial de correcciones.
- El filtro de periodo deja completar la edición del año antes de actualizar la URL y recargar los datos.
- El inicio separa la agenda de hoy del resumen financiero por país y moneda. La privacidad de importes se conserva en el navegador de forma independiente para la cuenta propia y para cada cuenta representada. Los valores siguen disponibles al editar y el CSV requiere confirmación cuando la privacidad está activa.

## Contratos e infraestructura

| Ruta                                                            | Uso                                                                                                                                     |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/home?month=AAAA-MM-01`                             | Datos del periodo y resúmenes. `q` filtra el historial de movimientos.                                                                  |
| `POST /api/v1/home/{grupo}` y `PATCH /api/v1/home/{grupo}/{id}` | Crear y editar recetas, menús, listas, compras, categorías, movimientos, facturas, presupuestos, metas, aportaciones y eventos.         |
| `DELETE /api/v1/home/{grupo}/{id}`                              | Retirada lógica. Los movimientos vinculados a pagos se conservan.                                                                       |
| `POST /api/v1/home/bills/{id}/schedule`                         | Edita la programación y materializa vencimientos futuros idempotentes.                                                                  |
| `GET /api/v1/home/bills/{id}/history`                           | Consulta todos los periodos de una programación, con pagos y documentos autorizados.                                                    |
| `POST /api/v1/home/bills/{id}/pay`                              | Registra o vincula el gasto del pago y conserva un único movimiento por factura. Los vencimientos programados no dependen del pago.     |
| `PUT /api/v1/home/bills/{id}/document`                          | Vincula (`document_id`) o desvincula (`null`) el recibo de Documents, también en facturas pagadas, sin cambiar importe, fechas ni pago. |
| `POST /api/v1/home/meals/copy`                                  | Copia planificación dentro de un intervalo de hasta 32 días.                                                                            |
| `POST /api/v1/home/shopping_lists/{id}/from-meals` y `.../copy` | Genera compras o duplica la lista.                                                                                                      |
| `GET /api/v1/home/ledger.csv` y `PATCH /api/v1/home/settings`   | Exporta movimientos y configura la moneda en modo Administrador.                                                                        |

`apps/home-api` se ejecuta en el servidor Express común. `apps/home-web` compila en Vite y llega al navegador desde `/home/`. La migración `1760000033000` crea el esquema `home`. La migración `1760000035000` conserva los identificadores, importes e historial y asigna la moneda que tenía configurada cada hogar. COP se asigna a Colombia, EUR a España y las demás monedas a Otro. La copia coordinada y la portable incorporan las cuentas, transferencias, deudas y pagos. [ADR 027](../adr/027-authentication-y-home.md) · [Guía de Home](../user-guide/home.md)

Las lecturas financieras aceptan `country` y `currency`. `POST /api/v1/home/transfers` registra ambos importes y comprueba la tasa con aritmética exacta antes de guardar. Las rutas bajo `/api/v1/home/debts/{id}/payments` registran y corrigen pagos en una transacción. La parte de capital reduce tanto la deuda como la cuenta. Los informes incluyen intereses y comisiones como gastos y agrupan los totales por moneda. Los importes se conservan como enteros de dos decimales, tal como se almacenaban antes de la migración.

## Límites y validación posterior

La moneda de configuración se usa como preferencia inicial. La recurrencia genera los vencimientos a partir de la programación de la serie, con independencia de los pagos; un pago repetido responde con un aviso controlado y **Corregir pago** revierte o desvincula solo el gasto de esa factura y conserva los vencimientos siguientes. La programación existente se conserva en el registro JSON de factura. La migración `1760000053000` mantiene la fecha programada como identidad estable de cada vencimiento y limita la unicidad de la fecha efectiva a los vencimientos activos. La vista semanal muestra los siete días completos aunque cruce de un mes al siguiente: la navegación usa semanas de lunes a domingo con rangos explícitos `from`/`to` hacia la API, y el panel del hogar ancla menús y eventos en el día actual con independencia del periodo consultado. Los listados largos, incluido el historial de cada elemento, ofrecen **Cargar más**. El CSV reúne los movimientos y los dos lados de cada transferencia, con sus monedas originales. Las cuotas y los vencimientos de las deudas se mantienen manualmente según el acuerdo con el acreedor.

El entorno aislado reprodujo dos fallos en la carga inicial. Nginx respondía con una redirección a la ruta de la API con barra final y PostgreSQL devolvía `42P18` en consultas con parámetros reservados sin uso. Las diez secciones se comprobaron con Chromium, tanto en Vite como en Docker. Los ensayos sintéticos comprobaron pagos simultáneos, reversión y pago posterior, recurrencia a fin de mes, compras regeneradas, retiros concurrentes, calendario entre meses y referencias documentales autorizadas. [Validaciones pendientes](pending-fixes.md#authentication-y-home)

Chromium confirmó que se puede escribir el año completo sin cambiar la URL durante la edición; al salir del campo, Home aplica el periodo. Si se vacía el selector, recupera el periodo vigente.
