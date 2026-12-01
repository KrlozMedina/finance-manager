# Referencia de API

La aplicación expone endpoints REST mediante Route Handlers de Next.js. La versión documentada es `/api/v1`.

> Esta referencia recoge los endpoints descritos en el README original. No sustituye los contratos de request/response definidos en el código. Para conocer esquemas exactos, consulta los Route Handlers y servicios correspondientes.

## Autenticación

| Método | Endpoint | Descripción |
|---|---|---|
| GET | `/api/v1/auth` | Obtiene información del usuario autenticado. |

## Espacios de trabajo

| Método | Endpoint | Descripción |
|---|---|---|
| GET | `/api/v1/workspaces` | Lista los espacios de trabajo disponibles. |
| GET | `/api/v1/workspaces/active` | Obtiene el espacio de trabajo activo. |
| POST | `/api/v1/workspaces/active` | Selecciona el espacio de trabajo activo. |

## Cuentas

| Método | Endpoint | Descripción |
|---|---|---|
| GET | `/api/v1/accounts` | Lista las cuentas accesibles. |
| POST | `/api/v1/accounts` | Crea una cuenta. |
| GET | `/api/v1/accounts/summary` | Obtiene resúmenes de saldos. |
| GET | `/api/v1/accounts/[accountId]` | Obtiene el detalle de una cuenta. |
| PATCH | `/api/v1/accounts/[accountId]` | Actualiza información de una cuenta. |
| DELETE | `/api/v1/accounts/[accountId]` | Archiva una cuenta. |

## Categorías

| Método | Endpoint | Descripción |
|---|---|---|
| GET | `/api/v1/categories` | Lista las categorías del espacio activo. |
| POST | `/api/v1/categories` | Crea una categoría personalizada. |
| PATCH | `/api/v1/categories/[categoryId]` | Actualiza una categoría o cambia su estado. |

El listado admite el parámetro `includeArchived`. La actualización admite los campos `name`, `icon`, `color` y `status` (`active` o `archived`). Las operaciones requieren los permisos correspondientes.

## Transacciones

| Método | Endpoint | Descripción |
|---|---|---|
| GET | `/api/v1/transactions` | Lista movimientos con filtros y paginación. |
| POST | `/api/v1/transactions` | Crea un movimiento financiero. |

El dominio contempla ingresos, gastos, transferencias y movimientos de tarjetas de crédito.

### Parámetros de consulta

| Parámetro | Descripción |
|---|---|
| `type` | Filtra por tipo de movimiento. |
| `status` | Filtra por estado. |
| `accountId` | Filtra por cuenta de origen o destino. |
| `categoryId` | Filtra por categoría, distribución o categoría de comisión. |
| `search` | Busca en las descripciones. |
| `startDate` | Fecha inicial del filtro. |
| `endDate` | Fecha final del filtro. |
| `page` | Página solicitada. |
| `limit` | Cantidad de registros por página. |

Las fechas con formato `YYYY-MM-DD` se interpretan como días calendario completos en la zona horaria `America/Bogota`.

## Dashboard

| Método | Endpoint | Descripción |
|---|---|---|
| GET | `/api/v1/dashboard/summary` | Obtiene resúmenes del panel financiero. |

## Contratos

Los esquemas exactos de solicitudes, respuestas, validaciones y errores deben consultarse en los Route Handlers y servicios de cada módulo. No se documentan aquí propiedades que no estén respaldadas por la implementación.
