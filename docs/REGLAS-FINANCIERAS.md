# Reglas financieras

Este documento reúne las reglas financieras descritas por el proyecto. Su objetivo es explicar cómo se registra el impacto de los movimientos y cómo se mantienen los saldos.

## 1. Libro mayor como fuente de verdad

Los saldos de las cuentas se calculan a partir de la suma de sus registros en el libro mayor (*ledger*). Los documentos de transacción describen los movimientos; los registros del libro mayor representan su impacto financiero.

Los saldos iniciales se representan mediante registros de apertura cuando corresponde.

## 2. Confirmación de movimientos

- Un movimiento pendiente no afecta el saldo de la cuenta.
- Al confirmar un movimiento, se generan los registros correspondientes en el libro mayor.
- Cancelar o eliminar lógicamente un movimiento pendiente no modifica los saldos.
- Los registros históricos del libro mayor se conservan.

## 3. Transferencias

Una transferencia genera dos movimientos relacionados:

- Débito en la cuenta de origen.
- Crédito en la cuenta de destino.

Cuando las cuentas utilizan monedas diferentes, se almacenan por separado el importe de origen y el importe de destino. La tasa de cambio utilizada se registra manualmente.

## 4. Comisiones

Las comisiones de transferencia se registran como movimientos separados asociados a la transferencia. Se descuentan de la cuenta de origen y utilizan la moneda de esa cuenta.

## 5. Movimientos de tarjetas de crédito

| Tipo de movimiento | Cuenta afectada | Impacto en el libro mayor |
|---|---|---|
| Compra | Tarjeta de crédito | Negativo |
| Interés | Tarjeta de crédito | Negativo |
| Devolución | Tarjeta de crédito | Positivo |
| Pago | Cuenta de origen y tarjeta | Negativo en origen; positivo en tarjeta |

Los pagos de tarjeta generan dos registros correspondientes. Las devoluciones hacen referencia a la compra original.

## 6. Distribución por categorías

Los movimientos de ingreso y gasto pueden distribuirse entre varias categorías. La distribución clasifica el importe del movimiento; no representa movimientos financieros adicionales.

## 7. Manejo de monedas

Cada cuenta mantiene su propia moneda. Los saldos de monedas diferentes se presentan por separado, salvo que se aplique una conversión explícita.

La integración automática con proveedores de tasas de cambio no está implementada según el estado documentado; las tasas se registran manualmente.

## 8. Integridad e idempotencia

El proyecto documenta operaciones atómicas e idempotencia para proteger el registro de movimientos frente a duplicaciones. Los registros de reversión conservan el historial del impacto financiero.
