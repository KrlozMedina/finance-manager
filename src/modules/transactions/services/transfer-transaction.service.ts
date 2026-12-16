import mongoose, { Types } from "mongoose";

import { AccountModel } from "@/modules/accounts/account.model";
import { CategoryModel } from "@/modules/categories/category.model";
import { TransactionModel } from "@/modules/transactions/transaction.model";
import { LedgerEntryModel } from "@/modules/transactions/ledger-entry.model";

import { connectDB } from "@/lib/mongodb/connection";
import { getCurrencyFactor } from "@/lib/currency/currency";

import { fail } from "../transaction.errors";

import type {
  CreateTransferTransactionInput,
} from "../transaction.types";

const TRANSFER_ACCOUNT_TYPES = [
  "bank",
  "savings",
  "cash",
  "digital_wallet",
] as const;

function isValidObjectId(value: string): boolean {
  return Types.ObjectId.isValid(value);
}

function isIdempotencyDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const mongoError = error as {
    code?: number;
    keyPattern?: Record<string, unknown>;
  };

  return (
    mongoError.code === 11000 &&
    mongoError.keyPattern?.workspaceId === 1 &&
    mongoError.keyPattern?.idempotencyKey === 1
  );
}

function calculateExchangeRate(
  sourceAmountMinor: number,
  sourceCurrency: string,
  destinationAmountMinor: number,
  destinationCurrency: string
): string {
  const precision = 18;
  const numerator =
    BigInt(destinationAmountMinor) *
    getCurrencyFactor(sourceCurrency) *
    10n ** BigInt(precision);
  const denominator =
    BigInt(sourceAmountMinor) * getCurrencyFactor(destinationCurrency);

  const scaledRate = (numerator + denominator / 2n) / denominator;
  const integerPart = scaledRate / 10n ** BigInt(precision);
  const decimalPart = (scaledRate % 10n ** BigInt(precision))
    .toString()
    .padStart(precision, "0")
    .replace(/0+$/, "");

  return decimalPart
    ? `${integerPart.toString()}.${decimalPart}`
    : integerPart.toString();
}

function isSameTransferRequest(
  existing: {
    type: string;
    accountId: Types.ObjectId;
    destinationAccountId: Types.ObjectId | null;
    description: string;
    amountMinor: number;
    currency: string;
    date: Date;
    exchange: {
      toCurrency: string;
      convertedAmountMinor: number;
    } | null;
    fee: {
      amountMinor: number;
      currency: string;
      categoryId: Types.ObjectId;
    } | null;
    notes: string | null;
    status: string;
  },
  input: CreateTransferTransactionInput,
  sourceCurrency: string,
  destinationCurrency: string
): boolean {
  const normalizedFee = input.fee ?? null;

  return (
    existing.type === "transfer" &&
    existing.accountId.toString() === input.sourceAccountId &&
    existing.destinationAccountId?.toString() === input.destinationAccountId &&
    existing.description === input.description.trim() &&
    existing.amountMinor === input.amountMinor &&
    existing.currency === sourceCurrency &&
    existing.exchange?.toCurrency ===
      (sourceCurrency === destinationCurrency ? undefined : destinationCurrency) &&
    (existing.exchange?.convertedAmountMinor ?? input.amountMinor) ===
      input.destinationAmountMinor &&
    (existing.fee?.amountMinor ?? null) ===
      (normalizedFee?.amountMinor ?? null) &&
    (existing.fee?.categoryId.toString() ?? null) ===
      (normalizedFee?.categoryId ?? null) &&
    (existing.fee?.currency ?? null) ===
      (normalizedFee ? sourceCurrency : null) &&
    (!input.date ||
      new Date(existing.date).getTime() === input.date.getTime()) &&
    (existing.notes ?? null) === (input.notes?.trim() || null) &&
    existing.status === (input.status ?? "confirmed")
  );
}

export async function createTransferTransaction(
  input: CreateTransferTransactionInput
) {
  const {
    workspaceId,
    userId,
    sourceAccountId,
    destinationAccountId,
    description,
    amountMinor,
    destinationAmountMinor,
    date = new Date(),
    fee = null,
    notes = null,
    status = "confirmed",
    idempotencyKey,
  } = input;

  if (
    !isValidObjectId(workspaceId) ||
    !isValidObjectId(userId) ||
    !isValidObjectId(sourceAccountId) ||
    !isValidObjectId(destinationAccountId)
  ) {
    fail("Los identificadores proporcionados no son válidos.");
  }

  if (
    new Types.ObjectId(sourceAccountId).equals(
      new Types.ObjectId(destinationAccountId)
    )
  ) {
    fail("La cuenta de origen y destino deben ser diferentes.");
  }

  if (
    typeof description !== "string" ||
    description.trim().length < 2 ||
    description.trim().length > 150
  ) {
    fail("La descripción debe tener entre 2 y 150 caracteres.");
  }

  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    fail("El importe de origen debe ser un entero seguro mayor que cero.");
  }

  if (
    !Number.isSafeInteger(destinationAmountMinor) ||
    destinationAmountMinor <= 0
  ) {
    fail("El importe de destino debe ser un entero seguro mayor que cero.");
  }

  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    fail("La fecha de la transferencia no es válida.");
  }

  if (!["pending", "confirmed"].includes(status)) {
    fail("El estado de la transferencia no es válido.");
  }

  if (
    idempotencyKey !== undefined &&
    (typeof idempotencyKey !== "string" ||
      idempotencyKey.trim().length === 0 ||
      idempotencyKey.trim().length > 128)
  ) {
    fail("La clave de idempotencia no es válida.");
  }

  if (notes !== null && notes !== undefined && typeof notes !== "string") {
    fail("Las notas de la transferencia no son válidas.");
  }

  if (fee) {
    if (
      !Number.isSafeInteger(fee.amountMinor) ||
      fee.amountMinor <= 0 ||
      !isValidObjectId(fee.categoryId)
    ) {
      fail("Los datos de la comisión no son válidos.");
    }

    if (!Number.isSafeInteger(amountMinor + fee.amountMinor)) {
      fail("El débito total supera el límite permitido.");
    }
  }

  const normalizedKey = idempotencyKey?.trim();

  await connectDB();
  const session = await mongoose.startSession();

  let createdTransactionId: Types.ObjectId | null = null;
  let duplicate = false;

  try {
    await session.withTransaction(async () => {
      const workspaceObjectId = new Types.ObjectId(workspaceId);
      const userObjectId = new Types.ObjectId(userId);

      const sourceAccount = await AccountModel.findOne({
        _id: new Types.ObjectId(sourceAccountId),
        workspaceId: workspaceObjectId,
        status: "active",
        type: { $in: TRANSFER_ACCOUNT_TYPES },
        $or: [{ visibility: "shared" }, { createdBy: userObjectId }],
      }).session(session);

      const destinationAccount = await AccountModel.findOne({
        _id: new Types.ObjectId(destinationAccountId),
        workspaceId: workspaceObjectId,
        status: "active",
        type: { $in: TRANSFER_ACCOUNT_TYPES },
        $or: [{ visibility: "shared" }, { createdBy: userObjectId }],
      }).session(session);

      if (!sourceAccount || !destinationAccount) {
        fail(
          "Una de las cuentas no existe, no está disponible o no tienes acceso.",
          404
        );
      }

      const sourceCurrency = sourceAccount.currency.toUpperCase();
      const destinationCurrency = destinationAccount.currency.toUpperCase();

      if (
        sourceCurrency === destinationCurrency &&
        amountMinor !== destinationAmountMinor
      ) {
        fail(
          "Cuando las cuentas utilizan la misma moneda, los importes deben ser iguales."
        );
      }

      const exchange =
        sourceCurrency === destinationCurrency
          ? null
          : {
              fromCurrency: sourceCurrency,
              toCurrency: destinationCurrency,
              rate: calculateExchangeRate(
                amountMinor,
                sourceCurrency,
                destinationAmountMinor,
                destinationCurrency
              ),
              convertedAmountMinor: destinationAmountMinor,
            };

      if (normalizedKey) {
        const existing = await TransactionModel.findOne({
          workspaceId: workspaceObjectId,
          idempotencyKey: normalizedKey,
        }).session(session);

        if (existing) {
          if (
            !isSameTransferRequest(
              existing,
              input,
              sourceCurrency,
              destinationCurrency
            )
          ) {
            fail(
              "La clave de idempotencia ya fue utilizada con datos diferentes.",
              409
            );
          }

          createdTransactionId = existing._id;
          duplicate = true;
          return;
        }
      }

      if (fee) {
        const feeCategory = await CategoryModel.findOne({
          _id: new Types.ObjectId(fee.categoryId),
          workspaceId: workspaceObjectId,
          type: "expense",
          status: "active",
        }).session(session);

        if (!feeCategory) {
          fail("La categoría de la comisión no existe o no es válida.");
        }
      }

      const [transaction] = await TransactionModel.create(
        [
          {
            workspaceId: workspaceObjectId,
            accountId: sourceAccount._id,
            destinationAccountId: destinationAccount._id,
            type: "transfer",
            description: description.trim(),
            date,
            amountMinor,
            currency: sourceCurrency,
            categoryId: null,
            splits: [],
            exchange,
            fee: fee
              ? {
                  amountMinor: fee.amountMinor,
                  currency: sourceCurrency,
                  categoryId: new Types.ObjectId(fee.categoryId),
                }
              : null,
            idempotencyKey: normalizedKey ?? null,
            notes: notes?.trim() || null,
            status,
            createdBy: userObjectId,
          },
        ],
        { session }
      );

      createdTransactionId = transaction._id;

      if (status === "confirmed") {
        const entries: {
          workspaceId: Types.ObjectId;
          transactionId: Types.ObjectId;
          accountId: Types.ObjectId;
          type: "transfer_out" | "transfer_in" | "fee";
          amountMinor: number;
          currency: string;
          effectiveAt: Date;
          reversalOf: null;
          createdBy: Types.ObjectId;
        }[] = [
          {
            workspaceId: workspaceObjectId,
            transactionId: transaction._id,
            accountId: sourceAccount._id,
            type: "transfer_out",
            amountMinor: -amountMinor,
            currency: sourceCurrency,
            effectiveAt: date,
            reversalOf: null,
            createdBy: userObjectId,
          },
          {
            workspaceId: workspaceObjectId,
            transactionId: transaction._id,
            accountId: destinationAccount._id,
            type: "transfer_in",
            amountMinor: destinationAmountMinor,
            currency: destinationCurrency,
            effectiveAt: date,
            reversalOf: null,
            createdBy: userObjectId,
          },
        ];

        if (fee) {
          entries.push({
            workspaceId: workspaceObjectId,
            transactionId: transaction._id,
            accountId: sourceAccount._id,
            type: "fee",
            amountMinor: -fee.amountMinor,
            currency: sourceCurrency,
            effectiveAt: date,
            reversalOf: null,
            createdBy: userObjectId,
          });
        }

        await LedgerEntryModel.create(entries, {
          session,
          ordered: true,
        });
      }
    });

    if (!createdTransactionId) {
      throw new Error("No se pudo crear la transferencia.");
    }

    const transaction = await TransactionModel.findById(
      createdTransactionId
    ).lean();

    if (!transaction) {
      throw new Error("No se pudo recuperar la transferencia.");
    }

    return { transaction, duplicate };
  } catch (error) {
    if (normalizedKey && isIdempotencyDuplicateKeyError(error)) {
      const existing = await TransactionModel.findOne({
        workspaceId: new Types.ObjectId(workspaceId),
        idempotencyKey: normalizedKey,
      });

      if (existing) {
        const [sourceAccount, destinationAccount] = await Promise.all([
          AccountModel.findOne({
            _id: sourceAccountId,
            workspaceId: new Types.ObjectId(workspaceId),
          }),
          AccountModel.findOne({
            _id: destinationAccountId,
            workspaceId: new Types.ObjectId(workspaceId),
          }),
        ]);

        if (
          sourceAccount &&
          destinationAccount &&
          isSameTransferRequest(
            existing,
            input,
            sourceAccount.currency,
            destinationAccount.currency
          )
        ) {
          return { transaction: existing, duplicate: true };
        }

        fail(
          "La clave de idempotencia ya fue utilizada con datos diferentes.",
          409
        );
      }
    }

    throw error;
  } finally {
    await session.endSession();
  }
}