import mongoose, { Types } from "mongoose";

import { AccountModel } from "@/modules/accounts/account.model";
import { CategoryModel } from "@/modules/categories/category.model";
import { TransactionModel } from "@/modules/transactions/transaction.model";
import { LedgerEntryModel } from "@/modules/transactions/ledger-entry.model";

import { connectDB } from "@/lib/mongodb/connection";
import { getCurrencyFactor } from "@/lib/currency/currency";

import { fail } from "../transaction.errors";

import type {
  ConfirmFinancialTransactionInput,
  CancelFinancialTransactionInput,
  DeleteFinancialTransactionInput,
  UpdateFinancialTransactionInput,
} from "../transaction.types";

const SUPPORTED_ACCOUNT_TYPES = [
  "bank",
  "savings",
  "cash",
  "digital_wallet",
] as const;

const CARD_ACCOUNT_TYPES = ["credit_card"] as const;

const TRANSFER_ACCOUNT_TYPES = [
  ...SUPPORTED_ACCOUNT_TYPES,
  "loan_liability",
  "loan_receivable",
] as const;

const CARD_CHARGE_CATEGORY_TYPE = "expense" as const;

function isValidObjectId(value: string): boolean {
  return Types.ObjectId.isValid(value);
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

export async function confirmFinancialTransaction(
  input: ConfirmFinancialTransactionInput
) {
  const { workspaceId, userId, transactionId } = input;

  if (
    !isValidObjectId(workspaceId) ||
    !isValidObjectId(userId) ||
    !isValidObjectId(transactionId)
  ) {
    fail("Los identificadores proporcionados no son válidos.");
  }

  await connectDB();
  const session = await mongoose.startSession();
  let confirmedTransactionId: Types.ObjectId | null = null;

  try {
    await session.withTransaction(async () => {
      const workspaceObjectId = new Types.ObjectId(workspaceId);
      const transactionObjectId = new Types.ObjectId(transactionId);
      const userObjectId = new Types.ObjectId(userId);

      const transaction = await TransactionModel.findOne({
        _id: transactionObjectId,
        workspaceId: workspaceObjectId,
        deletedAt: null,
      }).session(session);

      if (!transaction) {
        fail("La transacción no existe.", 404);
      }

      if (transaction.status !== "pending") {
        fail(
          "La transacción no está pendiente y no puede confirmarse.",
          409
        );
      }

      const supportedTypes = [
        "income",
        "expense",
        "transfer",
        "card_payment",
        "card_purchase",
        "card_interest",
        "card_refund",
      ];

      if (!supportedTypes.includes(transaction.type)) {
        fail("Este tipo de movimiento todavía no admite confirmación.", 409);
      }

      // ------------------------------------------------------------
      // Movimientos de tarjetas de crédito
      // ------------------------------------------------------------
      if (
        transaction.type === "card_payment" ||
        transaction.type === "card_purchase" ||
        transaction.type === "card_interest" ||
        transaction.type === "card_refund"
      ) {
        if (transaction.type === "card_refund") {
          if (!transaction.originalTransactionId) fail("El reembolso no tiene una compra original asociada.", 409);

          const original = await TransactionModel.findOne({
            _id: transaction.originalTransactionId, workspaceId: workspaceObjectId,
            type: "card_purchase", status: "confirmed", deletedAt: null,
          }).session(session);
          if (!original) fail("La compra original no existe o no está confirmada.", 409);
          if (original.accountId.toString() !== transaction.accountId.toString() || original.currency.toUpperCase() !== transaction.currency.toUpperCase()) {
            fail("El reembolso no corresponde a la tarjeta o moneda de la compra.", 409);
          }

          const creditCardAccount = await AccountModel.findOne({
            _id: transaction.accountId, workspaceId: workspaceObjectId,
            status: "active", type: { $in: CARD_ACCOUNT_TYPES },
            currency: transaction.currency,
            $or: [{ visibility: "shared" }, { createdBy: userObjectId }],
          }).session(session);
          if (!creditCardAccount) fail("La tarjeta ya no está disponible o su moneda no coincide.", 409);

          // Fuerza conflicto de escritura entre confirmaciones concurrentes
          // vinculadas a la misma compra. MongoDB reintenta la transacción.
          const lockedOriginal = await TransactionModel.findOneAndUpdate({
            _id: original._id, workspaceId: workspaceObjectId,
            type: "card_purchase", status: "confirmed", deletedAt: null,
          }, { $inc: { refundRevision: 1 } }, { new: true, session });
          if (!lockedOriginal) fail("No se pudo reservar la compra para validar el reembolso.", 409);

          const originalSplits = (original.splits ?? []) as { categoryId: Types.ObjectId; amountMinor: number }[];
          if ((original.categoryId && originalSplits.length > 0) || (!original.categoryId && originalSplits.length === 0)) {
            fail("La compra original tiene una estructura de categorías inválida.", 409);
          }
          const originalAmounts = new Map<string, number>();
          if (original.categoryId) originalAmounts.set(original.categoryId.toString(), original.amountMinor);
          else for (const split of originalSplits) originalAmounts.set(split.categoryId.toString(), split.amountMinor);

          const refundSplits = (transaction.splits ?? []) as {
            categoryId: Types.ObjectId;
            amountMinor: number;
          }[];
          if (
            (transaction.categoryId && refundSplits.length > 0) ||
            (!transaction.categoryId && refundSplits.length === 0)
          ) {
            fail("El reembolso tiene una estructura de categorías inválida.", 409);
          }

          if (
            refundSplits.some(
              (split) =>
                !Number.isSafeInteger(split.amountMinor) ||
                split.amountMinor <= 0 ||
                !Types.ObjectId.isValid(split.categoryId)
            )
          ) {
            fail("Una o más divisiones del reembolso no son válidas.", 409);
          }

          const refundCategoryIds = transaction.categoryId
            ? [transaction.categoryId]
            : refundSplits.map((split) => split.categoryId);

          const refundCategoryIdValues = refundCategoryIds.map((id) =>
            id.toString()
          );

          if (
            new Set(refundCategoryIdValues).size !==
            refundCategoryIdValues.length
          ) {
            fail("No puedes repetir categorías en las divisiones del reembolso.", 409);
          }

          const refundAmounts = new Map<string, number>();
          if (transaction.categoryId) refundAmounts.set(transaction.categoryId.toString(), transaction.amountMinor);
          else for (const split of transaction.splits ?? []) {
            const id = split.categoryId.toString();
            refundAmounts.set(id, (refundAmounts.get(id) ?? 0) + split.amountMinor);
          }

          const refundTotal = [...refundAmounts.values()].reduce((sum, amount) => sum + amount, 0);
          if (!Number.isSafeInteger(transaction.amountMinor) || transaction.amountMinor <= 0 || refundTotal !== transaction.amountMinor || refundAmounts.size === 0) {
            fail("El detalle del reembolso no coincide con su importe.", 409);
          }

          if (!Number.isSafeInteger(refundTotal) || refundTotal <= 0) {
            fail("El importe total del reembolso no es válido.", 409);
          }

          const categories = await CategoryModel.find({
            _id: { $in: refundCategoryIds }, workspaceId: workspaceObjectId,
            type: CARD_CHARGE_CATEGORY_TYPE, status: "active",
          }).session(session);
          if (categories.length !== refundCategoryIds.length) fail("Una o más categorías del reembolso ya no están disponibles.", 409);
          for (const categoryId of refundAmounts.keys()) {
            if (!originalAmounts.has(categoryId)) fail("El reembolso contiene una categoría ajena a la compra original.", 409);
          }

          const previousRefunds = await TransactionModel.find({
            workspaceId: workspaceObjectId, originalTransactionId: original._id,
            type: "card_refund", status: "confirmed", deletedAt: null,
          }).session(session);
          const refundedAmounts = new Map<string, number>();
          for (const refund of previousRefunds) {
            if (refund.categoryId) {
              const id = refund.categoryId.toString();
              refundedAmounts.set(id, (refundedAmounts.get(id) ?? 0) + refund.amountMinor);
            } else for (const split of refund.splits ?? []) {
              const id = split.categoryId.toString();
              refundedAmounts.set(id, (refundedAmounts.get(id) ?? 0) + split.amountMinor);
            }
          }

          for (const [categoryId, requestedAmount] of refundAmounts) {
            const originalAmount = originalAmounts.get(categoryId)!;
            const alreadyRefunded = refundedAmounts.get(categoryId) ?? 0;
            const remainingAmount = originalAmount - alreadyRefunded;
            if (!Number.isSafeInteger(alreadyRefunded) || remainingAmount < 0 || requestedAmount > remainingAmount) {
              fail("El importe solicitado supera el saldo disponible para reembolso en una categoría.", 409);
            }
          }

          const updatedRefund = await TransactionModel.findOneAndUpdate({
            _id: transactionObjectId, workspaceId: workspaceObjectId,
            type: "card_refund", status: "pending", deletedAt: null,
          }, { $set: { status: "confirmed" } }, { new: true, runValidators: true, session });
          if (!updatedRefund) fail("El reembolso dejó de estar pendiente.", 409);

          await LedgerEntryModel.create([{
            workspaceId: workspaceObjectId, transactionId: transaction._id,
            accountId: creditCardAccount._id, type: "transaction",
            amountMinor: transaction.amountMinor, currency: transaction.currency,
            effectiveAt: transaction.date, reversalOf: null, createdBy: userObjectId,
          }], { session });
          confirmedTransactionId = updatedRefund._id;
          return;
        }

        const isCardPayment = transaction.type === "card_payment";

        if (isCardPayment) {
          if (
            !Number.isSafeInteger(transaction.amountMinor) ||
            transaction.amountMinor <= 0
          ) {
            fail("El importe del pago con tarjeta no es válido.", 409);
          }

          // Un pago necesita una cuenta de origen y una tarjeta destino.
          if (!transaction.creditCardAccountId) {
            fail("El pago no tiene una tarjeta asociada.", 409);
          }

          if (
            transaction.accountId.equals(transaction.creditCardAccountId)
          ) {
            fail(
              "La cuenta de origen y la tarjeta de crédito deben ser diferentes.",
              409
            );
          }

          const [paymentAccount, creditCardAccount] = await Promise.all([
            AccountModel.findOne({
              _id: transaction.accountId,
              workspaceId: workspaceObjectId,
              status: "active",
              type: { $in: SUPPORTED_ACCOUNT_TYPES },
              currency: transaction.currency,
              $or: [
                { visibility: "shared" },
                { createdBy: userObjectId },
              ],
            }).session(session),

            AccountModel.findOne({
              _id: transaction.creditCardAccountId,
              workspaceId: workspaceObjectId,
              status: "active",
              type: "credit_card",
              currency: transaction.currency,
              $or: [
                { visibility: "shared" },
                { createdBy: userObjectId },
              ],
            }).session(session),
          ]);

          if (!paymentAccount || !creditCardAccount) {
            fail("La cuenta de origen o la tarjeta ya no está disponible.", 409);
          }

          const updated = await TransactionModel.findOneAndUpdate(
            {
              _id: transactionObjectId,
              workspaceId: workspaceObjectId,
              status: "pending",
              deletedAt: null,
            },
            { $set: { status: "confirmed" } },
            { new: true, runValidators: true, session }
          );

          if (!updated) {
            fail("El pago dejó de estar pendiente.", 409);
          }

          await LedgerEntryModel.create(
            [
              {
                workspaceId: workspaceObjectId,
                transactionId: transaction._id,
                accountId: paymentAccount._id,
                type: "transfer_out",
                amountMinor: -transaction.amountMinor,
                currency: transaction.currency,
                effectiveAt: transaction.date,
                reversalOf: null,
                createdBy: userObjectId,
              },
              {
                workspaceId: workspaceObjectId,
                transactionId: transaction._id,
                accountId: creditCardAccount._id,
                type: "transfer_in",
                amountMinor: transaction.amountMinor,
                currency: transaction.currency,
                effectiveAt: transaction.date,
                reversalOf: null,
                createdBy: userObjectId,
              },
            ],
            { session, ordered: true }
          );

          confirmedTransactionId = updated._id;
          return;
        }

        // Compras e intereses: la cuenta asociada debe ser una tarjeta.
        const creditCardAccount = await AccountModel.findOne({
          _id: transaction.accountId,
          workspaceId: workspaceObjectId,
          status: "active",
          type: "credit_card",
          currency: transaction.currency,
          $or: [
            { visibility: "shared" },
            { createdBy: userObjectId },
          ],
        }).session(session);

        if (!creditCardAccount) {
          fail("La tarjeta ya no está disponible o su moneda no coincide.", 409);
        }

        if (
          !Number.isSafeInteger(transaction.amountMinor) ||
          transaction.amountMinor <= 0
        ) {
          fail("El importe del movimiento de tarjeta no es válido.", 409);
        }

        if (transaction.type === "card_interest" && !transaction.categoryId) {
          fail("Los intereses deben tener una categoría.", 409);
        }

        if (
          transaction.categoryId &&
          transaction.splits.length > 0
        ) {
          fail("El movimiento no puede tener categoría y divisiones simultáneamente.");
        }

        if (
          transaction.type === "card_purchase" &&
          !transaction.categoryId &&
          transaction.splits.length === 0
        ) {
          fail("La compra debe tener una categoría o divisiones.", 409);
        }

        if (transaction.type === "card_interest" && transaction.splits.length > 0) {
          fail("Los intereses deben tener una única categoría.", 409);
        }

        if (transaction.categoryId) {
          const category = await CategoryModel.findOne({
            _id: transaction.categoryId,
            workspaceId: workspaceObjectId,
            type: CARD_CHARGE_CATEGORY_TYPE,
            status: "active",
          }).session(session);

          if (!category) {
            fail("La categoría del movimiento ya no está disponible.", 409);
          }
        }

        if (transaction.splits.length > 0) {
          const splits = transaction.splits as {
            categoryId: Types.ObjectId;
            amountMinor: number;
          }[];

          if (
            splits.some(
              (split) =>
                !Number.isSafeInteger(split.amountMinor) ||
                split.amountMinor <= 0
            )
          ) {
            fail("Una o más divisiones de la compra no son válidas.", 409);
          }

          const categories = await CategoryModel.find({
            _id: {
              $in: splits.map(
                (split: { categoryId: Types.ObjectId; amountMinor: number }) =>
                  split.categoryId
              ),
            },
            workspaceId: workspaceObjectId,
            type: CARD_CHARGE_CATEGORY_TYPE,
            status: "active",
          }).session(session);

          if (categories.length !== splits.length) {
            fail("Una o más categorías de la compra ya no están disponibles.", 409);
          }

          const splitCategoryIds = splits.map(
            (split) => split.categoryId.toString()
          );

          if (
            new Set(splitCategoryIds).size !== splitCategoryIds.length
          ) {
            fail(
              "No puedes repetir categorías en las divisiones de la compra.",
              409
            );
          }

          const total = splits.reduce(
            (
              sum: number,
              split: { categoryId: Types.ObjectId; amountMinor: number }
            ) => sum + split.amountMinor,
            0
          );

          if (
          !Number.isSafeInteger(total) ||
          total !== transaction.amountMinor
        ) {
          fail("Las divisiones de la compra no coinciden con su importe.", 409);
        }
        }

        const updated = await TransactionModel.findOneAndUpdate(
          {
            _id: transactionObjectId,
            workspaceId: workspaceObjectId,
            status: "pending",
            deletedAt: null,
          },
          { $set: { status: "confirmed" } },
          { new: true, runValidators: true, session }
        );

        if (!updated) {
          fail("El movimiento de tarjeta dejó de estar pendiente.", 409);
        }

        // Una compra o interés aumenta el saldo adeudado.
        await LedgerEntryModel.create(
          [
            {
              workspaceId: workspaceObjectId,
              transactionId: transaction._id,
              accountId: creditCardAccount._id,
              type: "transaction",
              amountMinor: -transaction.amountMinor,
              currency: transaction.currency,
              effectiveAt: transaction.date,
              reversalOf: null,
              createdBy: userObjectId,
            },
          ],
          { session }
        );

        confirmedTransactionId = updated._id;
        return;
      }

      if (transaction.type === "transfer") {
        if (!transaction.destinationAccountId) {
          fail("La transferencia no tiene una cuenta de destino.");
        }

        if (
          transaction.accountId.equals(transaction.destinationAccountId)
        ) {
          fail("La cuenta de origen y destino deben ser diferentes.", 409);
        }

        const [sourceAccount, destinationAccount] = await Promise.all([
          AccountModel.findOne({
            _id: transaction.accountId,
            workspaceId: workspaceObjectId,
            status: "active",
            type: { $in: TRANSFER_ACCOUNT_TYPES },
            currency: transaction.currency,
            $or: [{ visibility: "shared" }, { createdBy: userObjectId }],
          }).session(session),
          AccountModel.findOne({
            _id: transaction.destinationAccountId,
            workspaceId: workspaceObjectId,
            status: "active",
            type: { $in: TRANSFER_ACCOUNT_TYPES },
            $or: [{ visibility: "shared" }, { createdBy: userObjectId }],
          }).session(session),
        ]);

        if (!sourceAccount || !destinationAccount) {
          fail(
            "La cuenta de origen o destino ya no está disponible.",
            409
          );
        }

        if (
          !Number.isSafeInteger(transaction.amountMinor) ||
          transaction.amountMinor <= 0
        ) {
          fail("El importe de la transferencia no es válido.", 409);
        }

        const destinationCurrency = destinationAccount.currency.toUpperCase();
        const destinationAmountMinor =
          transaction.exchange?.convertedAmountMinor ??
          transaction.amountMinor;

        if (
          !Number.isSafeInteger(destinationAmountMinor) ||
          destinationAmountMinor <= 0
        ) {
          fail("El importe recibido por la cuenta destino no es válido.", 409);
        }

        if (
          sourceAccount.currency.toUpperCase() === destinationCurrency &&
          destinationAmountMinor !== transaction.amountMinor
        ) {
          fail("Los importes de la transferencia no son coherentes.");
        }

        if (
          sourceAccount.currency.toUpperCase() !== destinationCurrency &&
          (!transaction.exchange ||
            transaction.exchange.fromCurrency !== sourceAccount.currency.toUpperCase() ||
            transaction.exchange.toCurrency !== destinationCurrency)
        ) {
          fail("La conversión de moneda de la transferencia no es válida.");
        }

        if (
          sourceAccount.currency.toUpperCase() !== destinationCurrency &&
          transaction.exchange?.rate !==
            calculateExchangeRate(
              transaction.amountMinor,
              sourceAccount.currency.toUpperCase(),
              destinationAmountMinor,
              destinationCurrency
            )
        ) {
          fail("La tasa de cambio de la transferencia no es coherente.", 409);
        }

        if (transaction.fee) {
          if (
            !Number.isSafeInteger(transaction.fee.amountMinor) ||
            transaction.fee.amountMinor <= 0
          ) {
            fail("El importe de la comisión no es válido.", 409);
          }

          if (
            transaction.fee.currency.toUpperCase() !==
            sourceAccount.currency.toUpperCase()
          ) {
            fail("La moneda de la comisión no coincide con la cuenta de origen.", 409);
          }

          const feeCategory = await CategoryModel.findOne({
            _id: transaction.fee.categoryId,
            workspaceId: workspaceObjectId,
            type: "expense",
            status: "active",
          }).session(session);

          if (!feeCategory) {
            fail("La categoría de la comisión ya no está disponible.", 409);
          }
        }

        const totalDebit =
          transaction.amountMinor + (transaction.fee?.amountMinor ?? 0);

        if (!Number.isSafeInteger(totalDebit)) {
          fail("El débito total de la transferencia supera el límite permitido.");
        }

        const updated = await TransactionModel.findOneAndUpdate(
          {
            _id: transactionObjectId,
            workspaceId: workspaceObjectId,
            status: "pending",
            deletedAt: null,
          },
          { $set: { status: "confirmed" } },
          { new: true, runValidators: true, session }
        );

        if (!updated) {
          fail("La transferencia dejó de estar pendiente.", 409);
        }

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
            accountId: transaction.accountId,
            type: "transfer_out",
            amountMinor: -transaction.amountMinor,
            currency: transaction.currency,
            effectiveAt: transaction.date,
            reversalOf: null,
            createdBy: userObjectId,
          },
          {
            workspaceId: workspaceObjectId,
            transactionId: transaction._id,
            accountId: transaction.destinationAccountId,
            type: "transfer_in",
            amountMinor: destinationAmountMinor,
            currency: destinationCurrency,
            effectiveAt: transaction.date,
            reversalOf: null,
            createdBy: userObjectId,
          },
        ];

        if (transaction.fee) {
          entries.push({
            workspaceId: workspaceObjectId,
            transactionId: transaction._id,
            accountId: transaction.accountId,
            type: "fee",
            amountMinor: -transaction.fee.amountMinor,
            currency: transaction.currency,
            effectiveAt: transaction.date,
            reversalOf: null,
            createdBy: userObjectId,
          });
        }

        await LedgerEntryModel.create(entries, { session });
        confirmedTransactionId = updated._id;
        return;
      }

      const account = await AccountModel.findOne({
        _id: transaction.accountId,
        workspaceId: workspaceObjectId,
        status: "active",
        type: { $in: SUPPORTED_ACCOUNT_TYPES },
        currency: transaction.currency,
        $or: [{ visibility: "shared" }, { createdBy: userObjectId }],
      }).session(session);

      if (!account) {
        fail("La cuenta ya no está disponible.", 409);
      }

      if (
        !Number.isSafeInteger(transaction.amountMinor) ||
        transaction.amountMinor <= 0
      ) {
        fail("El importe del movimiento no es válido.", 409);
      }

      const updated = await TransactionModel.findOneAndUpdate(
        {
          _id: transactionObjectId,
          workspaceId: workspaceObjectId,
          status: "pending",
          deletedAt: null,
        },
        { $set: { status: "confirmed" } },
        { new: true, runValidators: true, session }
      );

      if (!updated) {
        fail("La transacción dejó de estar pendiente.", 409);
      }

      const signedAmount =
        transaction.type === "income"
          ? transaction.amountMinor
          : -transaction.amountMinor;

      await LedgerEntryModel.create(
        [
          {
            workspaceId: workspaceObjectId,
            transactionId: transaction._id,
            accountId: transaction.accountId,
            type: "transaction",
            amountMinor: signedAmount,
            currency: transaction.currency,
            effectiveAt: transaction.date,
            reversalOf: null,
            createdBy: userObjectId,
          },
        ],
        { session }
      );

      confirmedTransactionId = updated._id;
    });

    if (!confirmedTransactionId) {
      throw new Error("No se pudo confirmar la transacción.");
    }

    const transaction = await TransactionModel.findById(
      confirmedTransactionId
    ).lean();

    if (!transaction) {
      throw new Error("No se pudo recuperar la transacción confirmada.");
    }

    return { transaction };
  } finally {
    await session.endSession();
  }
}

export async function cancelFinancialTransaction(
  input: CancelFinancialTransactionInput
) {
  const { workspaceId, userId, transactionId } = input;

  if (
    !isValidObjectId(workspaceId) ||
    !isValidObjectId(userId) ||
    !isValidObjectId(transactionId)
  ) {
    fail("Los identificadores proporcionados no son válidos.");
  }

  await connectDB();

  const session = await mongoose.startSession();

  try {
    let cancelledTransactionId: Types.ObjectId | null = null;

    await session.withTransaction(async () => {
      const workspaceObjectId = new Types.ObjectId(workspaceId);
      const transactionObjectId = new Types.ObjectId(transactionId);

      const transaction = await TransactionModel.findOneAndUpdate(
        {
          _id: transactionObjectId,
          workspaceId: workspaceObjectId,
          status: "pending",
          deletedAt: null,
        },
        {
          $set: { status: "cancelled" },
        },
        {
          new: true,
          runValidators: true,
          session,
        }
      );

      if (!transaction) {
        const existing = await TransactionModel.findOne({
          _id: transactionObjectId,
          workspaceId: workspaceObjectId,
        }).session(session);

        if (!existing) {
          fail("La transacción no existe.", 404);
        }

        fail(
          "La transacción no está pendiente y no puede cancelarse.",
          409
        );
      }

      cancelledTransactionId = transaction._id;
    });

    if (!cancelledTransactionId) {
      throw new Error("No se pudo cancelar la transacción.");
    }

    const transaction = await TransactionModel.findById(
      cancelledTransactionId
    ).lean();

    if (!transaction) {
      throw new Error("No se pudo recuperar la transacción cancelada.");
    }

    return { transaction };
  } finally {
    await session.endSession();
  }
}

export async function deleteFinancialTransaction(
  input: DeleteFinancialTransactionInput
) {
  const { workspaceId, userId, transactionId } = input;

  if (
    !isValidObjectId(workspaceId) ||
    !isValidObjectId(userId) ||
    !isValidObjectId(transactionId)
  ) {
    fail("Los identificadores proporcionados no son válidos.");
  }

  await connectDB();

  const session = await mongoose.startSession();
  let deletedTransactionId: Types.ObjectId | null = null;

  try {
    await session.withTransaction(async () => {
      const workspaceObjectId = new Types.ObjectId(workspaceId);
      const userObjectId = new Types.ObjectId(userId);
      const transactionObjectId = new Types.ObjectId(transactionId);

      const transaction = await TransactionModel.findOneAndUpdate(
        {
          _id: transactionObjectId,
          workspaceId: workspaceObjectId,
          status: "pending",
          deletedAt: null,
        },
        {
          $set: {
            deletedAt: new Date(),
            deletedBy: userObjectId,
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        }
      );

      if (!transaction) {
        const existing = await TransactionModel.findOne({
          _id: transactionObjectId,
          workspaceId: workspaceObjectId,
        }).session(session);

        if (!existing) {
          fail("La transacción no existe.", 404);
        }

        if (existing.deletedAt) {
          fail("La transacción ya fue eliminada.", 409);
        }

        fail(
          "Solo se pueden eliminar movimientos pendientes.",
          409
        );
      }

      deletedTransactionId = transaction._id;
    });

    if (!deletedTransactionId) {
      throw new Error("No se pudo eliminar la transacción.");
    }

    const transaction = await TransactionModel.findById(
      deletedTransactionId
    ).lean();

    if (!transaction) {
      throw new Error("No se pudo recuperar la transacción eliminada.");
    }

    return { transaction };
  } finally {
    await session.endSession();
  }
}

export async function updateFinancialTransaction(
  input: UpdateFinancialTransactionInput
) {
  const {
    workspaceId,
    userId,
    transactionId,
    accountId,
    destinationAccountId,
    description,
    amountMinor,
    destinationAmountMinor,
    currency,
    date,
    categoryId,
    splits,
    fee,
    notes,
  } = input;

  if (
    !isValidObjectId(workspaceId) ||
    !isValidObjectId(userId) ||
    !isValidObjectId(transactionId)
  ) {
    fail("Los identificadores proporcionados no son válidos.");
  }

  if (accountId !== undefined && !isValidObjectId(accountId)) {
    fail("El identificador de cuenta no es válido.");
  }

  if (
    destinationAccountId !== undefined &&
    !isValidObjectId(destinationAccountId)
  ) {
    fail("El identificador de cuenta de destino no es válido.");
  }

  if (
    description !== undefined &&
    (
      typeof description !== "string" ||
      description.trim().length < 2 ||
      description.trim().length > 150
    )
  ) {
    fail("La descripción debe tener entre 2 y 150 caracteres.");
  }

  if (
    amountMinor !== undefined &&
    (!Number.isSafeInteger(amountMinor) || amountMinor <= 0)
  ) {
    fail("El importe debe ser un entero seguro mayor que cero.");
  }

  if (
    destinationAmountMinor !== undefined &&
    (!Number.isSafeInteger(destinationAmountMinor) ||
      destinationAmountMinor <= 0)
  ) {
    fail("El importe de destino debe ser un entero seguro mayor que cero.");
  }

  if (
    currency !== undefined &&
    (typeof currency !== "string" || !/^[A-Za-z]{3}$/.test(currency))
  ) {
    fail("El código de moneda no es válido.");
  }

  if (
    date !== undefined &&
    (!(date instanceof Date) || Number.isNaN(date.getTime()))
  ) {
    fail("La fecha del movimiento no es válida.");
  }

  if (
    categoryId !== undefined &&
    categoryId !== null &&
    !isValidObjectId(categoryId)
  ) {
    fail("El identificador de categoría no es válido.");
  }

  if (splits !== undefined && !Array.isArray(splits)) {
    fail("Las divisiones por categoría no son válidas.");
  }

  if (
    splits?.some(
      (split) =>
        !split ||
        typeof split.categoryId !== "string" ||
        !isValidObjectId(split.categoryId) ||
        !Number.isSafeInteger(split.amountMinor) ||
        split.amountMinor <= 0
    )
  ) {
    fail("Una o más divisiones por categoría no son válidas.");
  }

  if (
    fee !== undefined &&
    fee !== null &&
    (
      !Number.isSafeInteger(fee.amountMinor) ||
      fee.amountMinor <= 0 ||
      !isValidObjectId(fee.categoryId)
    )
  ) {
    fail("Los datos de la comisión no son válidos.");
  }

  if (
    notes !== undefined &&
    notes !== null &&
    typeof notes !== "string"
  ) {
    fail("Las notas no son válidas.");
  }

  await connectDB();

  const session = await mongoose.startSession();
  let updatedTransactionId: Types.ObjectId | null = null;

  try {
    await session.withTransaction(async () => {
      const workspaceObjectId = new Types.ObjectId(workspaceId);
      const userObjectId = new Types.ObjectId(userId);
      const transactionObjectId = new Types.ObjectId(transactionId);

      const existing = await TransactionModel.findOne({
        _id: transactionObjectId,
        workspaceId: workspaceObjectId,
        deletedAt: null,
      }).session(session);

      if (!existing) {
        fail("La transacción no existe.", 404);
      }

      if (existing.status !== "pending") {
        fail("Solo se pueden editar movimientos pendientes.", 409);
      }

      const finalAccountId = accountId ?? existing.accountId.toString();
      const finalDescription =
        description !== undefined ? description.trim() : existing.description;
      const finalAmountMinor = amountMinor ?? existing.amountMinor;
      const finalDate = date ?? existing.date;
      const finalNotes =
        notes !== undefined ? notes?.trim() || null : existing.notes;

      // ------------------------------------------------------------
      // Transferencias pendientes
      // ------------------------------------------------------------
      if (existing.type === "transfer") {
        if (
          currency !== undefined ||
          categoryId !== undefined ||
          splits !== undefined
        ) {
          fail(
            "En una transferencia, la moneda depende de las cuentas y no se admiten categorías ni divisiones."
          );
        }

        const finalDestinationAccountId =
          destinationAccountId ??
          existing.destinationAccountId?.toString();

        if (!finalDestinationAccountId) {
          fail("La transferencia no tiene una cuenta de destino.");
        }

        if (
          new Types.ObjectId(finalAccountId).equals(
            new Types.ObjectId(finalDestinationAccountId)
          )
        ) {
          fail("La cuenta de origen y destino deben ser diferentes.");
        }

        const sourceAccount = await AccountModel.findOne({
          _id: new Types.ObjectId(finalAccountId),
          workspaceId: workspaceObjectId,
          status: "active",
          type: { $in: TRANSFER_ACCOUNT_TYPES },
          $or: [
            { visibility: "shared" },
            { createdBy: userObjectId },
          ],
        }).session(session);

        const destinationAccount = await AccountModel.findOne({
          _id: new Types.ObjectId(finalDestinationAccountId),
          workspaceId: workspaceObjectId,
          status: "active",
          type: { $in: TRANSFER_ACCOUNT_TYPES },
          $or: [
            { visibility: "shared" },
            { createdBy: userObjectId },
          ],
        }).session(session);

        if (!sourceAccount || !destinationAccount) {
          fail(
            "La cuenta de origen o destino no existe, no está disponible o no tienes acceso.",
            404
          );
        }

        const sourceCurrency = sourceAccount.currency.toUpperCase();
        const destinationCurrency =
          destinationAccount.currency.toUpperCase();

        const sourceAmountChanged =
          finalAmountMinor !== existing.amountMinor;
        const destinationAccountChanged =
          finalDestinationAccountId !==
          existing.destinationAccountId?.toString();
        const currencyPairChanged =
          sourceCurrency !== existing.currency ||
          destinationCurrency !==
            (existing.exchange?.toCurrency ?? existing.currency);

        let finalDestinationAmountMinor: number;

        if (destinationAmountMinor !== undefined) {
          finalDestinationAmountMinor = destinationAmountMinor;
        } else if (sourceCurrency === destinationCurrency) {
          finalDestinationAmountMinor = finalAmountMinor;
        } else if (
          !sourceAmountChanged &&
          !destinationAccountChanged &&
          !currencyPairChanged &&
          existing.exchange
        ) {
          finalDestinationAmountMinor =
            existing.exchange.convertedAmountMinor;
        } else {
          fail(
            "Debes proporcionar el importe de destino al cambiar el importe o las cuentas de una transferencia entre monedas diferentes."
          );
        }

        if (
          sourceCurrency === destinationCurrency &&
          finalAmountMinor !== finalDestinationAmountMinor
        ) {
          fail(
            "Cuando las cuentas utilizan la misma moneda, los importes deben ser iguales."
          );
        }

        const finalExchange =
          sourceCurrency === destinationCurrency
            ? null
            : {
                fromCurrency: sourceCurrency,
                toCurrency: destinationCurrency,
                rate: calculateExchangeRate(
                  finalAmountMinor,
                  sourceCurrency,
                  finalDestinationAmountMinor,
                  destinationCurrency
                ),
                convertedAmountMinor: finalDestinationAmountMinor,
              };

        const finalFee =
          fee !== undefined
            ? fee
            : existing.fee
              ? {
                  amountMinor: existing.fee.amountMinor,
                  categoryId: existing.fee.categoryId.toString(),
                }
              : null;

        if (finalFee) {
          if (
            !Number.isSafeInteger(finalAmountMinor + finalFee.amountMinor)
          ) {
            fail("El débito total de la transferencia supera el límite permitido.");
          }

          const feeCategory = await CategoryModel.findOne({
            _id: new Types.ObjectId(finalFee.categoryId),
            workspaceId: workspaceObjectId,
            type: "expense",
            status: "active",
          }).session(session);

          if (!feeCategory) {
            fail("La categoría de la comisión no existe o no es válida.");
          }
        }

        const updated = await TransactionModel.findOneAndUpdate(
          {
            _id: transactionObjectId,
            workspaceId: workspaceObjectId,
            type: "transfer",
            status: "pending",
            deletedAt: null,
          },
          {
            $set: {
              accountId: sourceAccount._id,
              destinationAccountId: destinationAccount._id,
              description: finalDescription,
              amountMinor: finalAmountMinor,
              currency: sourceCurrency,
              date: finalDate,
              exchange: finalExchange,
              fee: finalFee
                ? {
                    amountMinor: finalFee.amountMinor,
                    currency: sourceCurrency,
                    categoryId: new Types.ObjectId(finalFee.categoryId),
                  }
                : null,
              notes: finalNotes,
            },
          },
          {
            new: true,
            runValidators: true,
            session,
          }
        );

        if (!updated) {
          fail(
            "La transferencia dejó de estar pendiente y no pudo actualizarse.",
            409
          );
        }

        updatedTransactionId = updated._id;
        return;
      }

      // ------------------------------------------------------------
      // Compras con tarjeta pendientes
      // ------------------------------------------------------------
      if (existing.type === "card_purchase") {
        if (
          destinationAccountId !== undefined ||
          destinationAmountMinor !== undefined ||
          fee !== undefined ||
          currency !== undefined
        ) {
          fail("Una compra con tarjeta no admite cuenta de destino, conversión, comisión ni cambio directo de moneda.");
        }

        const account = await AccountModel.findOne({
          _id: new Types.ObjectId(finalAccountId),
          workspaceId: workspaceObjectId,
          status: "active",
          type: "credit_card",
          $or: [
            { visibility: "shared" },
            { createdBy: userObjectId },
          ],
        }).session(session);

        if (!account) {
          fail("La tarjeta no existe, no está activa o no tienes acceso.", 404);
        }

        const finalCategoryId =
          categoryId !== undefined
            ? categoryId
            : existing.categoryId?.toString() ?? null;

        const finalSplits: {
          categoryId: string;
          amountMinor: number;
        }[] =
          splits !== undefined
            ? splits
            : categoryId !== undefined
              ? []
              : ((existing.splits ?? []) as {
                categoryId: Types.ObjectId;
                amountMinor: number;
              }[]).map((split) => ({
                categoryId: split.categoryId.toString(),
                amountMinor: split.amountMinor,
              }));

        if (!finalCategoryId && finalSplits.length === 0) {
          fail("La compra debe tener una categoría o divisiones.");
        }

        if (finalCategoryId && finalSplits.length > 0) {
          fail("Utiliza una categoría principal o divisiones, no ambas.");
        }

        if (finalSplits.length > 0) {
          const categoryIds = finalSplits.map((split) => split.categoryId);

          if (new Set(categoryIds).size !== categoryIds.length) {
            fail("No puedes repetir categorías en las divisiones.");
          }

          const total = finalSplits.reduce(
            (sum, split) => sum + split.amountMinor,
            0
          );

          if (!Number.isSafeInteger(total) || total !== finalAmountMinor) {
            fail("La suma de las categorías debe coincidir con el importe.");
          }
        }

        if (finalCategoryId) {
          const category = await CategoryModel.findOne({
            _id: new Types.ObjectId(finalCategoryId),
            workspaceId: workspaceObjectId,
            type: "expense",
            status: "active",
          }).session(session);

          if (!category) {
            fail("La categoría no existe o no es válida para una compra.");
          }
        }

        if (finalSplits.length > 0) {
          const categories = await CategoryModel.find({
            _id: {
              $in: finalSplits.map(
                (split) => new Types.ObjectId(split.categoryId)
              ),
            },
            workspaceId: workspaceObjectId,
            type: "expense",
            status: "active",
          }).session(session);

          if (categories.length !== finalSplits.length) {
            fail("Una o más categorías de las divisiones no son válidas.");
          }
        }

        const updated = await TransactionModel.findOneAndUpdate(
          {
            _id: transactionObjectId,
            workspaceId: workspaceObjectId,
            type: "card_purchase",
            status: "pending",
            deletedAt: null,
          },
          {
            $set: {
              accountId: account._id,
              description: finalDescription,
              amountMinor: finalAmountMinor,
              currency: account.currency.toUpperCase(),
              date: finalDate,
              categoryId: finalCategoryId
                ? new Types.ObjectId(finalCategoryId)
                : null,
              splits: finalSplits.map((split) => ({
                categoryId: new Types.ObjectId(split.categoryId),
                amountMinor: split.amountMinor,
              })),
              notes: finalNotes,
            },
          },
          {
            new: true,
            runValidators: true,
            session,
          }
        );

        if (!updated) {
          fail(
            "La compra dejó de estar pendiente y no pudo actualizarse.",
            409
          );
        }

        updatedTransactionId = updated._id;
        return;
      }

      // ------------------------------------------------------------
      // Ingresos y gastos pendientes
      // ------------------------------------------------------------
      if (existing.type !== "income" && existing.type !== "expense") {
        fail("Este tipo de movimiento no admite esta operación.", 409);
      }

      if (
        destinationAccountId !== undefined ||
        destinationAmountMinor !== undefined ||
        fee !== undefined
      ) {
        fail(
          "Los campos de cuenta de destino, conversión y comisión solo se permiten en transferencias."
        );
      }

      const finalCurrency =
        currency !== undefined ? currency.toUpperCase() : existing.currency;

      const finalCategoryId =
        categoryId !== undefined
          ? categoryId
          : existing.categoryId?.toString() ?? null;

      const finalSplits =
        splits !== undefined
          ? splits
          : categoryId !== undefined
            ? []
            : ((existing.splits ?? []) as {
              categoryId: Types.ObjectId;
              amountMinor: number;
            }[]).map((split) => ({
              categoryId: split.categoryId.toString(),
              amountMinor: split.amountMinor,
            }));

      if (!finalCategoryId && finalSplits.length === 0) {
        fail("El movimiento debe tener una categoría o divisiones.");
      }

      if (finalCategoryId && finalSplits.length > 0) {
        fail("Utiliza una categoría principal o divisiones, no ambas.");
      }

      if (finalSplits.length > 0) {
        const categoryIds = finalSplits.map((split) => split.categoryId);

        if (new Set(categoryIds).size !== categoryIds.length) {
          fail("No puedes repetir categorías en las divisiones.");
        }

        const total = finalSplits.reduce(
          (sum, split) => sum + split.amountMinor,
          0
        );

        if (!Number.isSafeInteger(total) || total !== finalAmountMinor) {
          fail("La suma de las categorías debe coincidir con el importe.");
        }
      }

      const account = await AccountModel.findOne({
        _id: new Types.ObjectId(finalAccountId),
        workspaceId: workspaceObjectId,
        status: "active",
        type: { $in: SUPPORTED_ACCOUNT_TYPES },
        currency: finalCurrency,
        $or: [
          { visibility: "shared" },
          { createdBy: userObjectId },
        ],
      }).session(session);

      if (!account) {
        fail(
          "La cuenta no existe, no está disponible o su moneda no coincide.",
          404
        );
      }

      if (finalCategoryId) {
        const category = await CategoryModel.findOne({
          _id: new Types.ObjectId(finalCategoryId),
          workspaceId: workspaceObjectId,
          type: existing.type,
          status: "active",
        }).session(session);

        if (!category) {
          fail("La categoría no existe o no corresponde al movimiento.");
        }
      }

      if (finalSplits.length > 0) {
        const categories = await CategoryModel.find({
          _id: {
            $in: finalSplits.map(
              (split) => new Types.ObjectId(split.categoryId)
            ),
          },
          workspaceId: workspaceObjectId,
          type: existing.type,
          status: "active",
        }).session(session);

        if (categories.length !== finalSplits.length) {
          fail("Una o más categorías de las divisiones no son válidas.");
        }
      }

      const updated = await TransactionModel.findOneAndUpdate(
        {
          _id: transactionObjectId,
          workspaceId: workspaceObjectId,
          status: "pending",
          type: { $in: ["income", "expense"] },
          deletedAt: null,
        },
        {
          $set: {
            accountId: new Types.ObjectId(finalAccountId),
            description: finalDescription,
            amountMinor: finalAmountMinor,
            currency: finalCurrency,
            date: finalDate,
            categoryId: finalCategoryId
              ? new Types.ObjectId(finalCategoryId)
              : null,
            splits: finalSplits.map((split) => ({
              categoryId: new Types.ObjectId(split.categoryId),
              amountMinor: split.amountMinor,
            })),
            notes: finalNotes,
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        }
      );

      if (!updated) {
        fail(
          "El movimiento dejó de estar pendiente y no pudo actualizarse.",
          409
        );
      }

      updatedTransactionId = updated._id;
    });

    if (!updatedTransactionId) {
      throw new Error("No se pudo actualizar la transacción.");
    }

    const transaction = await TransactionModel.findById(
      updatedTransactionId
    ).lean();

    if (!transaction) {
      throw new Error("No se pudo recuperar la transacción actualizada.");
    }

    return { transaction };
  } finally {
    await session.endSession();
  }
}