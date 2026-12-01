# Guía de usuario

Esta guía resume los flujos de uso documentados para Finance Manager. La disponibilidad de cada acción depende de los permisos del usuario y del estado de la funcionalidad en la aplicación.

## 1. Iniciar sesión

1. Abre la aplicación.
2. Selecciona la opción de autenticación con Google.
3. Completa el proceso de autenticación.
4. Accede a los espacios de trabajo disponibles.

Los permisos asociados al usuario determinan las operaciones que puede realizar.

## 2. Seleccionar un espacio de trabajo

1. Abre el selector de espacios de trabajo.
2. Selecciona el espacio personal o compartido.
3. Espera a que la aplicación sincronice la información correspondiente.

Las cuentas, categorías, transacciones y demás recursos financieros pertenecen al espacio de trabajo activo.

## 3. Administrar cuentas

Desde la sección de cuentas puedes crear y consultar cuentas financieras.

### Crear una cuenta

1. Selecciona la opción para crear una cuenta.
2. Elige el tipo de cuenta.
3. Ingresa el nombre.
4. Selecciona la entidad financiera cuando corresponda.
5. Configura la moneda.
6. Registra el saldo inicial.
7. Completa los campos específicos del tipo de cuenta.
8. Guarda la cuenta.

Tipos documentados:

| Tipo | Descripción |
|---|---|
| Cuenta bancaria | Cuenta bancaria convencional. |
| Cuenta de ahorros | Cuenta destinada al ahorro. |
| Efectivo | Dinero disponible en efectivo. |
| Billetera digital | Saldo en una billetera o plataforma digital. |
| Tarjeta de crédito | Cupo y deuda de una tarjeta de crédito. |
| Obligación por préstamo | Deuda pendiente. |
| Cuenta por cobrar | Dinero que otras personas deben al usuario. |

### Consultar y archivar

La vista de detalle puede mostrar el saldo o deuda, moneda, información de la cuenta, historial de movimientos y datos específicos de tarjetas de crédito.

Archivar una cuenta no elimina su historial financiero.

## 4. Administrar categorías

1. Abre la sección de categorías.
2. Crea una categoría de ingreso o gasto.
3. Configura su nombre.
4. Selecciona un icono y color cuando estén disponibles.
5. Crea subcategorías si las necesitas.
6. Guarda los cambios.

Las categorías pertenecen al espacio de trabajo y pueden archivarse o reactivarse.

## 5. Registrar ingresos

1. Abre el formulario de movimientos.
2. Selecciona **Ingreso**.
3. Elige la cuenta de destino.
4. Ingresa la descripción y el importe.
5. Selecciona la fecha.
6. Asigna una categoría o distribuye el importe entre varias.
7. Selecciona el estado correspondiente.
8. Guarda el movimiento.

## 6. Registrar gastos

1. Abre el formulario de movimientos.
2. Selecciona **Gasto**.
3. Elige la cuenta de origen.
4. Ingresa la descripción y el importe.
5. Selecciona la fecha.
6. Asigna una categoría o distribuye el importe entre varias.
7. Selecciona el estado correspondiente.
8. Guarda el movimiento.

## 7. Registrar transferencias

1. Abre el formulario de movimientos.
2. Selecciona **Transferencia**.
3. Elige la cuenta de origen y la cuenta de destino.
4. Ingresa el importe que se debitará del origen.
5. Ingresa el importe que se acreditará en el destino.
6. Si las monedas son diferentes, configura la información del cambio.
7. Registra una comisión si corresponde.
8. Ingresa la descripción y fecha.
9. Guarda la transferencia.

Una transferencia se representa como un movimiento con sus correspondientes registros en el libro mayor para ambas cuentas.

## 8. Registrar movimientos de tarjetas de crédito

Finance Manager distingue entre compras, intereses, devoluciones y pagos de tarjeta:

- **Compra:** aumenta la deuda pendiente de la tarjeta cuando se confirma.
- **Interés:** registra un cargo que aumenta la deuda.
- **Devolución:** se relaciona con la compra original y registra un movimiento positivo en la tarjeta.
- **Pago:** registra la salida desde una cuenta financiera y el movimiento correspondiente en la tarjeta.

## 9. Estados de los movimientos

| Estado | Descripción |
|---|---|
| Pendiente | Espera confirmación. |
| Confirmado | Su impacto financiero quedó registrado en el libro mayor. |
| Cancelado | El movimiento fue cancelado. |

Los movimientos pendientes pueden editarse, confirmarse o cancelarse según los permisos y el tipo de movimiento. Los movimientos confirmados y cancelados no se editan mediante el flujo actual documentado.

## 10. Consultar el historial

El detalle de una cuenta permite consultar sus movimientos. Los filtros documentados incluyen tipo, estado y rango de fechas. El historial admite paginación y puede mostrar descripción, fecha, importe, cuenta relacionada, categorías, distribución por categorías, tasa de cambio y comisiones.

Las transferencias entrantes y salientes se muestran desde la perspectiva de la cuenta consultada.

## 11. Interpretar los saldos

Los saldos se calculan a partir de los registros del libro mayor. Los importes de monedas diferentes se mantienen separados y no deben sumarse sin una conversión explícita.

Los saldos de tarjetas de crédito y obligaciones representan deudas, no efectivo disponible.
