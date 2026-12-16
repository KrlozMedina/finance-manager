import mongoose, { Types } from "mongoose";

import { AccountModel } from "@/modules/accounts/account.model";
import { TransactionModel, TransactionSplit } from "@/modules/transactions/transaction.model";
import { LedgerEntryModel } from "@/modules/transactions/ledger-entry.model";
import { connectDB } from "@/lib/mongodb/connection";

import { fail } from "../transaction.errors";
import type { ReverseFinancialTransactionInput } from "../transaction.types";

type OriginalType = "income" | "expense" | "transfer";

function isValidObjectId(value: string): boolean {
  return Types.ObjectId.isValid(value);
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === "object" && error !== null &&
    (error as { code?: number }).code === 11000;
}

function sameRequest(
  transaction: { reversalOf?: Types.ObjectId | null; reversalReason?: string | null; idempotencyKey?: string | null },
  originalId: string,
  reason: string,
): boolean {
  return transaction.reversalOf?.toString() === originalId &&
    transaction.reversalReason === reason;
}

/**
 * Comprueba que el usuario puede acceder a todas las cuentas afectadas
 * por la transacción original. Se usa también en los reintentos idempotentes,
 * antes de devolver una reversión ya existente.
 */
async function assertOriginalAccountsAccess(
  workspaceId: Types.ObjectId,
  userId: Types.ObjectId,
  originalId: Types.ObjectId,
): Promise<void> {
  const entries = await LedgerEntryModel.find({
    workspaceId,
    transactionId: originalId,
  }).select("accountId").lean();

  const accountIds = [...new Set(entries.map((entry) => entry.accountId.toString()))];

  if (accountIds.length === 0) {
    fail("No se encontraron cuentas relacionadas con esta reversión.", 409);
  }

  const accounts = await AccountModel.find({
    _id: { $in: accountIds.map((id) => new Types.ObjectId(id)) },
    workspaceId,
    $or: [{ visibility: "shared" }, { createdBy: userId }],
  }).select("_id").lean();

  if (accounts.length !== accountIds.length) {
    fail("No tienes acceso a todas las cuentas relacionadas con esta transacción.", 403);
  }
}

/**
 * Revierte completamente ingresos, gastos y transferencias confirmadas.
 * La operación original nunca se modifica; cada asiento original recibe
 * exactamente un asiento compensatorio en una única transacción MongoDB.
 */
export async function reverseFinancialTransaction(
  input: ReverseFinancialTransactionInput,
) {
  const { workspaceId, userId, transactionId } = input;
  const reason = input.reason?.trim();
  const idempotencyKey = input.idempotencyKey?.trim();

  if (![workspaceId, userId, transactionId].every(isValidObjectId)) {
    fail("Los identificadores proporcionados no son válidos.");
  }
  if (typeof reason !== "string" || reason.length < 5 || reason.length > 500) {
    fail("El motivo debe tener entre 5 y 500 caracteres.");
  }
  if (typeof idempotencyKey !== "string" || idempotencyKey.length < 8 || idempotencyKey.length > 128) {
    fail("La clave de idempotencia debe tener entre 8 y 128 caracteres.");
  }

  await connectDB();

  const workspaceObjectId = new Types.ObjectId(workspaceId);
  const userObjectId = new Types.ObjectId(userId);
  const originalObjectId = new Types.ObjectId(transactionId);

  // Reintento de una solicitud ya completada.
  const previous = await TransactionModel.findOne({
    workspaceId: workspaceObjectId,
    idempotencyKey,
    type: "reversal",
  }).lean();

  if (previous) {
    if (!sameRequest(previous, transactionId, reason)) {
      fail("La clave de idempotencia ya fue utilizada con datos diferentes.", 409);
    }
    await assertOriginalAccountsAccess(
      workspaceObjectId,
      userObjectId,
      originalObjectId,
    );
    return { transaction: previous, duplicate: true };
  }

  const session = await mongoose.startSession();
  let reversalId: Types.ObjectId | null = null;

  try {
    await session.withTransaction(async () => {
      const original = await TransactionModel.findOne({
        _id: originalObjectId,
        workspaceId: workspaceObjectId,
        deletedAt: null,
      }).session(session);

      if (!original) fail("La transacción no existe.", 404);
      if (original.status !== "confirmed") {
        fail("Solo se pueden revertir transacciones confirmadas.", 409);
      }
      if (!["income", "expense", "transfer"].includes(original.type)) {
        fail("Este tipo de operación todavía no admite reversión.", 409);
      }
      if (original.reversalOf || original.originalTransactionId || original.loanId) {
        fail("No se puede revertir una operación compensatoria, devolución o préstamo.", 409);
      }

      const reversalType = original.type as OriginalType;
      const originalEntries = await LedgerEntryModel.find({
        workspaceId: workspaceObjectId,
        transactionId: original._id,
      }).session(session);

      if (originalEntries.length === 0) {
        fail("No se encontraron movimientos contables para revertir.", 409);
      }

      // Verifica estructura y evita revertir una transacción con asientos
      // faltantes, duplicados o ajenos al alcance de esta primera fase.
      const allowedEntryTypes = reversalType === "transfer"
        ? ["transfer_out", "transfer_in", "fee"]
        : ["transaction"];
      if (originalEntries.some((entry) => !allowedEntryTypes.includes(entry.type))) {
        fail("La transacción contiene movimientos contables no compatibles con esta reversión.", 409);
      }

      if (reversalType !== "transfer" && originalEntries.length !== 1) {
        fail("La estructura contable del movimiento no es válida para revertir.", 409);
      }
      if (reversalType === "transfer") {
        const out = originalEntries.filter((entry) => entry.type === "transfer_out");
        const incoming = originalEntries.filter((entry) => entry.type === "transfer_in");
        const fees = originalEntries.filter((entry) => entry.type === "fee");
        if (out.length !== 1 || incoming.length !== 1 || fees.length > 1 ||
            originalEntries.length !== 2 + fees.length) {
          fail("La transferencia no tiene todos sus movimientos contables originales.", 409);
        }
        const exchange = original.exchange;
        const expectedDestinationCurrency = exchange?.toCurrency ?? original.currency;
        const expectedIncomingAmount = exchange?.convertedAmountMinor ?? original.amountMinor;

        // Si existe conversión, valida sus datos históricos antes de confiar
        // en ellos para construir los asientos compensatorios.
        if (exchange && (
          exchange.fromCurrency !== original.currency ||
          typeof exchange.toCurrency !== "string" ||
          exchange.toCurrency.length !== 3 ||
          !Number.isSafeInteger(exchange.convertedAmountMinor) ||
          exchange.convertedAmountMinor <= 0
        )) {
          fail("Los datos históricos de conversión de la transferencia no son válidos.", 409);
        }

        if (out[0].accountId.toString() !== original.accountId.toString() ||
            !original.destinationAccountId ||
            incoming[0].accountId.toString() !== original.destinationAccountId.toString() ||
            !Number.isSafeInteger(original.amountMinor) ||
            original.amountMinor <= 0 ||
            out[0].amountMinor !== -original.amountMinor ||
            out[0].currency !== original.currency ||
            incoming[0].amountMinor !== expectedIncomingAmount ||
            incoming[0].currency !== expectedDestinationCurrency) {
          fail("Los movimientos contables de la transferencia no coinciden con su registro.", 409);
        }
        if (fees.length === 1 &&
            (!original.fee ||
             !Number.isSafeInteger(original.fee.amountMinor) ||
             original.fee.amountMinor <= 0 ||
             fees[0].accountId.toString() !== original.accountId.toString() ||
             fees[0].amountMinor !== -original.fee.amountMinor ||
             fees[0].currency !== original.currency)) {
          fail("La comisión registrada no coincide con su movimiento contable.", 409);
        }
        if ((fees.length === 1) !== Boolean(original.fee)) {
          fail("No se pudo verificar la comisión original de la transferencia.", 409);
        }
      } else {
        const expectedAmount = reversalType === "income"
          ? original.amountMinor
          : -original.amountMinor;
        if (originalEntries[0].accountId.toString() !== original.accountId.toString() ||
            originalEntries[0].amountMinor !== expectedAmount ||
            originalEntries[0].currency !== original.currency) {
          fail("El movimiento contable no coincide con la transacción original.", 409);
        }
      }

      // Las cuentas deben existir y pertenecer al workspace. Pueden estar
      // archivadas; se mantiene la restricción de visibilidad del usuario.
      const accountIds = [...new Set(originalEntries.map((entry) => entry.accountId.toString()))];
      const accounts = await AccountModel.find({
        _id: { $in: accountIds.map((id) => new Types.ObjectId(id)) },
        workspaceId: workspaceObjectId,
        $or: [{ visibility: "shared" }, { createdBy: userObjectId }],
      }).session(session).select("_id type currency");

      if (accounts.length !== accountIds.length) {
        fail("No tienes acceso a todas las cuentas relacionadas con esta transacción.", 403);
      }

      const allowedAccountTypes = [
        "bank",
        "savings",
        "cash",
        "digital_wallet",
      ];

      const accountById = new Map(
        accounts.map((account) => [account._id.toString(), account]),
      );

      const hasUnsupportedAccount = accounts.some(
        (account) => !allowedAccountTypes.includes(account.type),
      );
      const hasCurrencyMismatch = originalEntries.some((entry) => {
        const account = accountById.get(entry.accountId.toString());
        return !account || account.currency !== entry.currency;
      });

      if (hasUnsupportedAccount || hasCurrencyMismatch) {
        fail(
          "La operación involucra cuentas o monedas no compatibles con la reversión general.",
          409,
        );
      }

      // Crear primero la transacción compensatoria; los asientos se insertan
      // dentro de la misma sesión y se revierten si algo falla.
      const [reversal] = await TransactionModel.create([{
        workspaceId: workspaceObjectId,
        accountId: original.accountId,
        destinationAccountId: reversalType === "transfer" ? original.destinationAccountId : null,
        type: "reversal",
        reversalOf: original._id,
        reversalReason: reason,
        reversalType,
        description: `Reversión: ${original.description}`.slice(0, 150),
        date: new Date(),
        amountMinor: original.amountMinor,
        currency: original.currency,
        categoryId: reversalType === "transfer" ? null : original.categoryId,
        splits: reversalType === "transfer"
          ? []
          : original.splits.map((split: TransactionSplit) => ({
          categoryId: split.categoryId,
          amountMinor: split.amountMinor,
        })),
        exchange: reversalType === "transfer" ? original.exchange : null,
        fee: reversalType === "transfer" ? original.fee : null,
        status: "confirmed",
        idempotencyKey,
        createdBy: userObjectId,
        notes: `Reversión completa de ${original._id.toString()}`,
      }], { session });

      await LedgerEntryModel.create(originalEntries.map((entry) => ({
        workspaceId: workspaceObjectId,
        transactionId: reversal._id,
        accountId: entry.accountId,
        type: "reversal",
        amountMinor: -entry.amountMinor,
        currency: entry.currency,
        effectiveAt: reversal.date,
        reversalOf: entry._id,
        createdBy: userObjectId,
      })), { session, ordered: true });

      reversalId = reversal._id;
    });

    if (!reversalId) throw new Error("No se pudo completar la reversión.");

    const transaction = await TransactionModel.findById(reversalId).lean();
    if (!transaction) throw new Error("No se pudo recuperar la reversión creada.");
    return { transaction, duplicate: false };
  } catch (error) {
    if (isDuplicateKey(error)) {
      const [byKey, byOriginal] = await Promise.all([
        TransactionModel.findOne({ workspaceId: workspaceObjectId, idempotencyKey, type: "reversal" }).lean(),
        TransactionModel.findOne({ workspaceId: workspaceObjectId, reversalOf: originalObjectId }).lean(),
      ]);
      if (byKey && sameRequest(byKey, transactionId, reason)) {
        await assertOriginalAccountsAccess(
          workspaceObjectId,
          userObjectId,
          originalObjectId,
        );
        return { transaction: byKey, duplicate: true };
      }
      if (byOriginal) fail("Esta transacción ya tiene una reversión registrada.", 409);
      fail("La clave de idempotencia ya fue utilizada.", 409);
    }
    throw error;
  } finally {
    await session.endSession();
  }
}
