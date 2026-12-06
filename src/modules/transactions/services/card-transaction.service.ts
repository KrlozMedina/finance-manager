import mongoose, { Types } from "mongoose";

import { AccountModel } from "@/modules/accounts/account.model";
import { CategoryModel } from "@/modules/categories/category.model";
import { TransactionModel } from "@/modules/transactions/transaction.model";
import { LedgerEntryModel } from "@/modules/transactions/ledger-entry.model";

import { connectDB } from "@/lib/mongodb/connection";
import { fail } from "../transaction.errors";

import type {
  CreateCardChargeInput,
  CreateCardPaymentInput,
  CreateCardRefundInput,
} from "../transaction.types";

const SUPPORTED_ACCOUNT_TYPES = [
  "bank",
  "savings",
  "cash",
  "digital_wallet",
] as const;

const CARD_CHARGE_CATEGORY_TYPE = "expense" as const;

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

export async function createCardCharge(
  input: CreateCardChargeInput
) {
  const {
    workspaceId,
    userId,
    accountId,
    type,
    description,
    amountMinor,
    currency,
    date = new Date(),
    categoryId = null,
    splits = [],
    notes = null,
    status = "confirmed",
    idempotencyKey,
  } = input;

  const dateWasProvided = input.date !== undefined;

  // Validaciones básicas.
  if (
    !isValidObjectId(workspaceId) ||
    !isValidObjectId(userId) ||
    !isValidObjectId(accountId)
  ) {
    fail("Los identificadores proporcionados no son válidos.");
  }

  if (!["card_purchase", "card_interest"].includes(type)) {
    fail("El tipo de movimiento de tarjeta no es válido.");
  }

  if (
    typeof description !== "string" ||
    description.trim().length < 2 ||
    description.trim().length > 150
  ) {
    fail("La descripción debe tener entre 2 y 150 caracteres.");
  }

  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    fail("El importe debe ser un entero seguro mayor que cero.");
  }

  if (typeof currency !== "string" || !/^[A-Za-z]{3}$/.test(currency)) {
    fail("El código de moneda no es válido.");
  }

  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    fail("La fecha del movimiento no es válida.");
  }

  if (!["pending", "confirmed"].includes(status)) {
    fail("El estado del movimiento no es válido.");
  }

  if (
    idempotencyKey !== undefined &&
    (
      typeof idempotencyKey !== "string" ||
      idempotencyKey.trim().length === 0 ||
      idempotencyKey.trim().length > 128
    )
  ) {
    fail("La clave de idempotencia no es válida.");
  }

  // Validar notas.
  if (notes !== null && typeof notes !== "string") {
    fail("Las notas del movimiento no son válidas.");
  }

  // Validar divisiones antes de consultar su longitud.
  if (!Array.isArray(splits)) {
    fail("Las divisiones por categoría no son válidas.");
  }

  // Validar categorías y divisiones.
  if (type === "card_interest" && (!categoryId || splits.length > 0)) {
    fail("Los intereses deben tener una única categoría.");
  }

  if (type === "card_purchase") {
    if (!categoryId && splits.length === 0) {
      fail("La compra debe tener una categoría o divisiones.");
    }

    if (categoryId && splits.length > 0) {
      fail("Utiliza una categoría principal o divisiones, no ambas.");
    }
  }

  if (categoryId && !isValidObjectId(categoryId)) {
    fail("El identificador de categoría no es válido.");
  }

  if (
    splits.some(
      (split) =>
        !split ||
        !isValidObjectId(split.categoryId) ||
        !Number.isSafeInteger(split.amountMinor) ||
        split.amountMinor <= 0
    )
  ) {
    fail("Una o más divisiones no son válidas.");
  }

  if (splits.length > 0) {
    const categoryIds = splits.map((split) =>
      split.categoryId.toString()
    );

    if (new Set(categoryIds).size !== categoryIds.length) {
      fail("No puedes repetir categorías en las divisiones.");
    }

    const total = splits.reduce(
      (sum, split) => sum + split.amountMinor,
      0
    );

    if (!Number.isSafeInteger(total) || total !== amountMinor) {
      fail("La suma de las divisiones debe coincidir con el importe.");
    }
  }

  const normalizedCurrency = currency.toUpperCase();
  const normalizedKey = idempotencyKey?.trim();
  const normalizedDescription = description.trim();
  const normalizedNotes = notes?.trim() || null;

  const normalizedSplits = splits
    .map((split) => ({
      categoryId: split.categoryId.toString(),
      amountMinor: split.amountMinor,
    }))
    .sort((a, b) => a.categoryId.localeCompare(b.categoryId));

  type ExistingCardCharge = {
    accountId: Types.ObjectId;
    type: string;
    description: string;
    amountMinor: number;
    currency: string;
    categoryId: Types.ObjectId | null;
    date: Date;
    notes: string | null;
    status: string;
    splits?: Array<{
      categoryId: Types.ObjectId;
      amountMinor: number;
    }>;
  };

  const isSameRequest = (existing: ExistingCardCharge): boolean => {
    const existingSplits = (existing.splits ?? [])
      .map((split) => ({
        categoryId: split.categoryId.toString(),
        amountMinor: split.amountMinor,
      }))
      .sort((a, b) => a.categoryId.localeCompare(b.categoryId));

    const sameSplits =
      existingSplits.length === normalizedSplits.length &&
      existingSplits.every(
        (split, index) =>
          split.categoryId === normalizedSplits[index].categoryId &&
          split.amountMinor === normalizedSplits[index].amountMinor
      );

    return (
      existing.accountId.toString() ===
        new Types.ObjectId(accountId).toString() &&
      existing.type === type &&
      existing.description === normalizedDescription &&
      existing.amountMinor === amountMinor &&
      existing.currency === normalizedCurrency &&
      (existing.categoryId?.toString() ?? null) ===
        (categoryId?.toString() ?? null) &&
      existing.status === status &&
      existing.notes === normalizedNotes &&
      sameSplits &&
      (
        !dateWasProvided ||
        existing.date.getTime() === date.getTime()
      )
    );
  };

  await connectDB();

  const session = await mongoose.startSession();

  let createdTransactionId: Types.ObjectId | null = null;
  let duplicate = false;

  try {
    try {
      await session.withTransaction(async () => {
        const workspaceObjectId = new Types.ObjectId(workspaceId);
        const userObjectId = new Types.ObjectId(userId);
        const accountObjectId = new Types.ObjectId(accountId);

        // Comprobar idempotencia.
        if (normalizedKey) {
          const existing = await TransactionModel.findOne({
            workspaceId: workspaceObjectId,
            idempotencyKey: normalizedKey,
          }).session(session);

          if (existing) {
            if (!isSameRequest(existing)) {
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

        // Validar tarjeta y permisos.
        const account = await AccountModel.findOne({
          _id: accountObjectId,
          workspaceId: workspaceObjectId,
          status: "active",
          type: "credit_card",
          currency: normalizedCurrency,
          $or: [
            { visibility: "shared" },
            { createdBy: userObjectId },
          ],
        }).session(session);

        if (!account) {
          fail(
            "La tarjeta no existe, no está disponible o su moneda no coincide.",
            404
          );
        }

        // Validar categoría principal.
        if (categoryId) {
          const category = await CategoryModel.findOne({
            _id: new Types.ObjectId(categoryId),
            workspaceId: workspaceObjectId,
            type: "expense",
            status: "active",
          }).session(session);

          if (!category) {
            fail("La categoría no existe o no es válida para un gasto.");
          }
        }

        // Validar categorías de las divisiones.
        if (splits.length > 0) {
          const categories = await CategoryModel.find({
            _id: {
              $in: splits.map(
                (split) => new Types.ObjectId(split.categoryId)
              ),
            },
            workspaceId: workspaceObjectId,
            type: "expense",
            status: "active",
          }).session(session);

          if (categories.length !== splits.length) {
            fail("Una o más categorías de las divisiones no son válidas.");
          }
        }

        // Crear movimiento.
        const [transaction] = await TransactionModel.create(
          [
            {
              workspaceId: workspaceObjectId,
              accountId: accountObjectId,
              destinationAccountId: null,
              type,
              description: normalizedDescription,
              date,
              amountMinor,
              currency: normalizedCurrency,
              categoryId: categoryId
                ? new Types.ObjectId(categoryId)
                : null,
              splits: splits.map((split) => ({
                categoryId: new Types.ObjectId(split.categoryId),
                amountMinor: split.amountMinor,
              })),
              exchange: null,
              idempotencyKey: normalizedKey ?? null,
              notes: normalizedNotes,
              status,
              createdBy: userObjectId,
            },
          ],
          { session }
        );

        createdTransactionId = transaction._id;

        // Una compra o interés confirmado aumenta la deuda.
        if (status === "confirmed") {
          await LedgerEntryModel.create(
            [
              {
                workspaceId: workspaceObjectId,
                transactionId: transaction._id,
                accountId: accountObjectId,
                type: "transaction",
                amountMinor: -amountMinor,
                currency: normalizedCurrency,
                effectiveAt: date,
                reversalOf: null,
                createdBy: userObjectId,
              },
            ],
            { session }
          );
        }
      });
    } catch (error) {
      // Recuperar solicitudes concurrentes con la misma clave.
      const isDuplicateKeyError =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === 11000;

      if (!isDuplicateKeyError || !normalizedKey) {
        throw error;
      }

      const existing = await TransactionModel.findOne({
        workspaceId: new Types.ObjectId(workspaceId),
        idempotencyKey: normalizedKey,
      }).lean();

      // Si no existe una transacción previa, el error corresponde
      // a otra restricción única y debe propagarse.
      if (!existing) {
        throw error;
      }

      if (!isSameRequest(existing)) {
        fail(
          "La clave de idempotencia ya fue utilizada con datos diferentes.",
          409
        );
      }

      createdTransactionId = existing._id;
      duplicate = true;
    }

    if (!createdTransactionId) {
      throw new Error("No se pudo crear el movimiento de tarjeta.");
    }

    const transaction = await TransactionModel.findById(
      createdTransactionId
    ).lean();

    if (!transaction) {
      throw new Error("No se pudo recuperar el movimiento.");
    }

    return {
      transaction,
      duplicate,
    };
  } finally {
    await session.endSession();
  }
}

export async function createCardPurchase(
  input: Omit<CreateCardChargeInput, "type">
) {
  return createCardCharge({
    ...input,
    type: "card_purchase",
  });
}

export async function createCardInterest(
  input: Omit<CreateCardChargeInput, "type" | "splits">
) {
  return createCardCharge({
    ...input,
    type: "card_interest",
    splits: [],
  });
}

export async function createCardRefund(
  input: CreateCardRefundInput
) {
  const {
    workspaceId, userId, originalTransactionId, description,
    amountMinor: requestedAmountMinor, date = new Date(),
    categoryId = null, splits = [], notes = null, idempotencyKey,
  } = input;

  if (!isValidObjectId(workspaceId) || !isValidObjectId(userId) || !isValidObjectId(originalTransactionId)) {
    fail("Los identificadores proporcionados no son válidos.");
  }
  if (typeof description !== "string" || description.trim().length < 2 || description.trim().length > 150) {
    fail("La descripción debe tener entre 2 y 150 caracteres.");
  }
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    fail("La fecha del reembolso no es válida.");
  }
  if (categoryId && !isValidObjectId(categoryId)) {
    fail("El identificador de categoría no es válido.");
  }
  if (!Array.isArray(splits)) fail("Las divisiones del reembolso no son válidas.");
  if (splits.some((split) => !split || !isValidObjectId(split.categoryId) || !Number.isSafeInteger(split.amountMinor) || split.amountMinor <= 0)) {
    fail("Una o más divisiones del reembolso no son válidas.");
  }
  if (categoryId && splits.length > 0) fail("Utiliza una categoría principal o divisiones, no ambas.");
  if (!categoryId && splits.length === 0) fail("El reembolso debe tener una categoría o divisiones.");
  if (idempotencyKey !== undefined && (typeof idempotencyKey !== "string" || idempotencyKey.trim().length === 0 || idempotencyKey.trim().length > 128)) {
    fail("La clave de idempotencia no es válida.");
  }
  if (notes !== null && notes !== undefined && typeof notes !== "string") {
    fail("Las notas del reembolso no son válidas.");
  }

  const splitCategoryIds = splits.map((split) => split.categoryId);
  if (new Set(splitCategoryIds).size !== splitCategoryIds.length) {
    fail("No puedes repetir categorías en las divisiones.");
  }
  const splitTotal = splits.reduce((sum, split) => sum + split.amountMinor, 0);
  if (!Number.isSafeInteger(splitTotal)) fail("El importe total del reembolso supera el límite permitido.");

  if (categoryId) {
    if (!Number.isSafeInteger(requestedAmountMinor) || requestedAmountMinor! <= 0) {
      fail("El importe del reembolso debe ser un entero seguro mayor que cero.");
    }
  } else if (requestedAmountMinor !== undefined && requestedAmountMinor !== splitTotal) {
    fail("El importe total debe coincidir con la suma de las divisiones.");
  }

  const amountMinor = categoryId ? requestedAmountMinor! : splitTotal;
  const normalizedKey = idempotencyKey?.trim();
  const normalizedDescription = description.trim();
  const normalizedNotes = notes?.trim() || null;

  await connectDB();
  const session = await mongoose.startSession();
  let createdTransactionId: Types.ObjectId | null = null;
  let duplicate = false;

  const isSameRefundRequest = (existing: {
    type: string;
    originalTransactionId: Types.ObjectId | null;
    description: string;
    amountMinor: number;
    categoryId: Types.ObjectId | null;
    splits: { categoryId: Types.ObjectId; amountMinor: number }[];
    date: Date;
    notes: string | null;
    status: string;
  }) => {
    const existingSplits = (existing.splits ?? []).map((split) => ({
      categoryId: split.categoryId.toString(), amountMinor: split.amountMinor,
    })).sort((a, b) => a.categoryId.localeCompare(b.categoryId));
    const requestedSplits = splits.map((split) => ({
      categoryId: split.categoryId, amountMinor: split.amountMinor,
    })).sort((a, b) => a.categoryId.localeCompare(b.categoryId));
    return existing.type === "card_refund" &&
      existing.originalTransactionId?.toString() === originalTransactionId &&
      existing.description === normalizedDescription &&
      existing.amountMinor === amountMinor &&
      (existing.categoryId?.toString() ?? null) === categoryId &&
      JSON.stringify(existingSplits) === JSON.stringify(requestedSplits) &&
      (!input.date || new Date(existing.date).getTime() === input.date.getTime()) &&
      (existing.notes ?? null) === normalizedNotes && existing.status === "pending";
  };

  try {
    await session.withTransaction(async () => {
      const workspaceObjectId = new Types.ObjectId(workspaceId);
      const userObjectId = new Types.ObjectId(userId);
      const originalObjectId = new Types.ObjectId(originalTransactionId);

      if (normalizedKey) {
        const existing = await TransactionModel.findOne({ workspaceId: workspaceObjectId, idempotencyKey: normalizedKey }).session(session);
        if (existing) {
          if (!isSameRefundRequest(existing)) fail("La clave de idempotencia ya fue utilizada con datos diferentes.", 409);
          createdTransactionId = existing._id;
          duplicate = true;
          return;
        }
      }

      const original = await TransactionModel.findOne({
        _id: originalObjectId, workspaceId: workspaceObjectId,
        type: "card_purchase", status: "confirmed", deletedAt: null,
      }).session(session);
      if (!original) fail("La compra original no existe o no está confirmada.", 404);

      // Verificar que la tarjeta asociada esté disponible y sea accesible.
      const creditCardAccount = await AccountModel.findOne({
        _id: original.accountId,
        workspaceId: workspaceObjectId,
        status: "active",
        type: "credit_card",
        currency: original.currency,
        $or: [
          { visibility: "shared" },
          { createdBy: userObjectId },
        ],
      }).session(session);

      if (!creditCardAccount) {
        fail(
          "La tarjeta no está disponible o no tienes acceso a ella.",
          409
        );
      }

      const originalSplits = (original.splits ?? []) as {
        categoryId: Types.ObjectId;
        amountMinor: number;
      }[];

      if (
        (original.categoryId && originalSplits.length > 0) ||
        (!original.categoryId && originalSplits.length === 0)
      ) {
        fail("La compra original tiene una estructura de categorías inválida.", 409);
      }

      if (
        !Number.isSafeInteger(original.amountMinor) ||
        original.amountMinor <= 0 ||
        originalSplits.some(
          (split) =>
            !Number.isSafeInteger(split.amountMinor) ||
            split.amountMinor <= 0 ||
            !Types.ObjectId.isValid(split.categoryId)
        )
      ) {
        fail("La compra original contiene divisiones no válidas.", 409);
      }

      if (originalSplits.length > 0) {
        const originalCategoryIds = originalSplits.map((split) =>
          split.categoryId.toString()
        );

        const originalTotal = originalSplits.reduce(
          (sum, split) => sum + split.amountMinor,
          0
        );

        if (
          new Set(originalCategoryIds).size !== originalCategoryIds.length ||
          !Number.isSafeInteger(originalTotal) ||
          originalTotal !== original.amountMinor
        ) {
          fail("Las divisiones de la compra original no coinciden con su importe.", 409);
        }
      }

      const originalAmounts = new Map<string, number>();

      if (original.categoryId) {
        originalAmounts.set(original.categoryId.toString(), original.amountMinor);
      } else {
        for (const split of originalSplits) {
          originalAmounts.set(split.categoryId.toString(), split.amountMinor);
        }
      }

      // Bloquear la compra original para evitar reembolsos concurrentes.
      const lockedOriginal = await TransactionModel.findOneAndUpdate(
        {
          _id: original._id,
          workspaceId: workspaceObjectId,
          type: "card_purchase",
          status: "confirmed",
          deletedAt: null,
        },
        { $inc: { refundRevision: 1 } },
        { new: true, session }
      );

      if (!lockedOriginal) {
        fail(
          "No se pudo reservar la compra para validar el reembolso.",
          409
        );
      }

      // Obtener reembolsos pendientes y confirmados.
      const previousRefunds = await TransactionModel.find({
        workspaceId: workspaceObjectId,
        originalTransactionId: original._id,
        type: "card_refund",
        status: { $in: ["pending", "confirmed"] },
        deletedAt: null,
      }).session(session);

      const refundedAmounts = new Map<string, number>();

      for (const refund of previousRefunds) {
        if (refund.categoryId) {
          const id = refund.categoryId.toString();
          refundedAmounts.set(
            id,
            (refundedAmounts.get(id) ?? 0) + refund.amountMinor
          );
        } else {
          for (const split of refund.splits ?? []) {
            const id = split.categoryId.toString();
            refundedAmounts.set(
              id,
              (refundedAmounts.get(id) ?? 0) + split.amountMinor
            );
          }
        }
      }

      // Construir el importe solicitado por categoría.
      const requestedAmounts = new Map<string, number>();

      if (categoryId) {
        requestedAmounts.set(categoryId, amountMinor);
      } else {
        for (const split of splits) {
          requestedAmounts.set(
            split.categoryId,
            split.amountMinor
          );
        }
      }

      // Validar disponibilidad por categoría.
      for (const [id, requestedAmount] of requestedAmounts) {
        const originalAmount = originalAmounts.get(id);

        if (originalAmount === undefined) {
          fail("El reembolso contiene categorías que no pertenecen a la compra.", 409);
        }

        const alreadyRefunded = refundedAmounts.get(id) ?? 0;
        const remainingAmount = originalAmount - alreadyRefunded;

        if (
          !Number.isSafeInteger(alreadyRefunded) ||
          remainingAmount < 0 ||
          requestedAmount > remainingAmount
        ) {
          fail("El importe solicitado supera el saldo disponible para reembolso.", 409);
        }
      }


      const refundCategoryIds = categoryId ? [new Types.ObjectId(categoryId)] : splits.map((split) => new Types.ObjectId(split.categoryId));
      const categories = await CategoryModel.find({
        _id: { $in: refundCategoryIds }, workspaceId: workspaceObjectId,
        type: CARD_CHARGE_CATEGORY_TYPE, status: "active",
      }).session(session);
      if (categories.length !== refundCategoryIds.length) fail("Una o más categorías del reembolso no están disponibles.");

      const [refund] = await TransactionModel.create([{
        workspaceId: workspaceObjectId, accountId: original.accountId,
        destinationAccountId: null, creditCardAccountId: null,
        originalTransactionId: original._id, type: "card_refund",
        description: normalizedDescription, date, amountMinor,
        currency: original.currency,
        categoryId: categoryId ? new Types.ObjectId(categoryId) : null,
        splits: splits.map((split) => ({ categoryId: new Types.ObjectId(split.categoryId), amountMinor: split.amountMinor })),
        exchange: null, fee: null, idempotencyKey: normalizedKey ?? null,
        notes: normalizedNotes, status: "pending", createdBy: userObjectId,
      }], { session });
      createdTransactionId = refund._id;
    });

    if (!createdTransactionId) throw new Error("No se pudo crear el reembolso.");
    const transaction = await TransactionModel.findById(createdTransactionId).lean();
    if (!transaction) throw new Error("No se pudo recuperar el reembolso.");
    return { transaction, duplicate };
  } catch (error) {
    if (normalizedKey && isIdempotencyDuplicateKeyError(error)) {
      const existing = await TransactionModel.findOne({ workspaceId: new Types.ObjectId(workspaceId), idempotencyKey: normalizedKey });
      if (existing) {
        if (!isSameRefundRequest(existing)) fail("La clave de idempotencia ya fue utilizada con datos diferentes.", 409);
        return { transaction: existing, duplicate: true };
      }
    }
    throw error;
  } finally {
    await session.endSession();
  }
}

export async function createCardPayment(
  input: CreateCardPaymentInput
) {
  const {
    workspaceId,
    userId,
    paymentAccountId,
    creditCardAccountId,
    description,
    amountMinor,
    date = new Date(),
    notes = null,
    status = "confirmed",
    idempotencyKey,
  } = input;

  const dateWasProvided = input.date !== undefined;

  // Validaciones básicas.
  if (
    !isValidObjectId(workspaceId) ||
    !isValidObjectId(userId) ||
    !isValidObjectId(paymentAccountId) ||
    !isValidObjectId(creditCardAccountId)
  ) {
    fail("Los identificadores proporcionados no son válidos.");
  }

  if (
    new Types.ObjectId(paymentAccountId).equals(
      new Types.ObjectId(creditCardAccountId)
    )
  ) {
    fail("La cuenta de origen y la tarjeta deben ser diferentes.");
  }

  if (
    typeof description !== "string" ||
    description.trim().length < 2 ||
    description.trim().length > 150
  ) {
    fail("La descripción debe tener entre 2 y 150 caracteres.");
  }

  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    fail("El importe debe ser un entero seguro mayor que cero.");
  }

  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    fail("La fecha del pago no es válida.");
  }

  if (!["pending", "confirmed"].includes(status)) {
    fail("El estado del pago no es válido.");
  }

  if (
    notes !== null &&
    notes !== undefined &&
    typeof notes !== "string"
  ) {
    fail("Las notas no son válidas.");
  }

  if (
    idempotencyKey !== undefined &&
    (
      typeof idempotencyKey !== "string" ||
      idempotencyKey.trim().length === 0 ||
      idempotencyKey.trim().length > 128
    )
  ) {
    fail("La clave de idempotencia no es válida.");
  }

  const normalizedKey = idempotencyKey?.trim();
  const normalizedDescription = description.trim();
  const normalizedNotes = notes?.trim() || null;

  const workspaceObjectId = new Types.ObjectId(workspaceId);
  const paymentAccountObjectId = new Types.ObjectId(paymentAccountId);
  const creditCardObjectId = new Types.ObjectId(creditCardAccountId);

  // Comparar una transacción existente con la solicitud recibida.
  const isSameRequest = (
    existing: {
      type: string;
      accountId: Types.ObjectId;
      creditCardAccountId?: Types.ObjectId | null;
      description: string;
      amountMinor: number;
      currency: string;
      date: Date;
      notes?: string | null;
      status: string;
    },
    paymentCurrency: string
  ) => {
    return (
      existing.type === "card_payment" &&
      existing.accountId.toString() === paymentAccountId &&
      existing.creditCardAccountId?.toString() === creditCardAccountId &&
      existing.description === normalizedDescription &&
      existing.amountMinor === amountMinor &&
      existing.currency === paymentCurrency &&
      existing.notes === normalizedNotes &&
      existing.status === status &&
      (
        !dateWasProvided ||
        new Date(existing.date).getTime() === date.getTime()
      )
    );
  };

  await connectDB();

  const session = await mongoose.startSession();

  let createdTransactionId: Types.ObjectId | null = null;
  let duplicate = false;

  try {
    try {
      await session.withTransaction(async () => {
        const userObjectId = new Types.ObjectId(userId);

        // Buscar cuenta de origen.
        const paymentAccount = await AccountModel.findOne({
          _id: paymentAccountObjectId,
          workspaceId: workspaceObjectId,
          status: "active",
          type: { $in: SUPPORTED_ACCOUNT_TYPES },
          $or: [
            { visibility: "shared" },
            { createdBy: userObjectId },
          ],
        }).session(session);

        // Buscar tarjeta de crédito.
        const creditCardAccount = await AccountModel.findOne({
          _id: creditCardObjectId,
          workspaceId: workspaceObjectId,
          status: "active",
          type: "credit_card",
          $or: [
            { visibility: "shared" },
            { createdBy: userObjectId },
          ],
        }).session(session);

        if (!paymentAccount || !creditCardAccount) {
          fail(
            "La cuenta de origen o la tarjeta no existe, no está disponible o no tienes acceso.",
            404
          );
        }

        const paymentCurrency = paymentAccount.currency.toUpperCase();
        const cardCurrency = creditCardAccount.currency.toUpperCase();

        if (paymentCurrency !== cardCurrency) {
          fail(
            "La cuenta de origen y la tarjeta deben utilizar la misma moneda."
          );
        }

        // Comprobar idempotencia.
        if (normalizedKey) {
          const existing = await TransactionModel.findOne({
            workspaceId: workspaceObjectId,
            idempotencyKey: normalizedKey,
          }).session(session);

          if (existing) {
            if (!isSameRequest(existing, paymentCurrency)) {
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

        // Crear movimiento.
        const [transaction] = await TransactionModel.create(
          [
            {
              workspaceId: workspaceObjectId,
              accountId: paymentAccount._id,
              destinationAccountId: null,
              creditCardAccountId: creditCardAccount._id,
              type: "card_payment",
              description: normalizedDescription,
              date,
              amountMinor,
              currency: paymentCurrency,
              categoryId: null,
              splits: [],
              exchange: null,
              fee: null,
              originalTransactionId: null,
              idempotencyKey: normalizedKey ?? null,
              notes: normalizedNotes,
              status,
              createdBy: userObjectId,
            },
          ],
          { session }
        );

        createdTransactionId = transaction._id;

        // Los pagos pendientes no afectan el ledger.
        if (status === "confirmed") {
          const entries = [
            {
              workspaceId: workspaceObjectId,
              transactionId: transaction._id,
              accountId: paymentAccount._id,
              type: "transfer_out" as const,
              amountMinor: -amountMinor,
              currency: paymentCurrency,
              effectiveAt: date,
              reversalOf: null,
              createdBy: userObjectId,
            },
            {
              workspaceId: workspaceObjectId,
              transactionId: transaction._id,
              accountId: creditCardAccount._id,
              type: "transfer_in" as const,
              amountMinor,
              currency: cardCurrency,
              effectiveAt: date,
              reversalOf: null,
              createdBy: userObjectId,
            },
          ];

          await LedgerEntryModel.create(entries, {
            session,
            ordered: true,
          });
        }
      });
    } catch (error) {
      // Recuperar solicitudes concurrentes con la misma clave.
      if (
        !normalizedKey ||
        !isIdempotencyDuplicateKeyError(error)
      ) {
        throw error;
      }

      const existing = await TransactionModel.findOne({
        workspaceId: workspaceObjectId,
        idempotencyKey: normalizedKey,
      }).lean();

      if (!existing) {
        throw error;
      }

      // Obtener la moneda asociada a la cuenta de origen.
      const paymentAccount = await AccountModel.findOne({
        _id: paymentAccountObjectId,
        workspaceId: workspaceObjectId,
      })
        .select("currency")
        .lean();

      if (!paymentAccount) {
        throw error;
      }

      const paymentCurrency = paymentAccount.currency.toUpperCase();

      if (!isSameRequest(existing, paymentCurrency)) {
        fail(
          "La clave de idempotencia ya fue utilizada con datos diferentes.",
          409
        );
      }

      return {
        transaction: existing,
        duplicate: true,
      };
    }

    if (!createdTransactionId) {
      throw new Error("No se pudo crear el pago de tarjeta.");
    }

    const transaction = await TransactionModel.findById(
      createdTransactionId
    ).lean();

    if (!transaction) {
      throw new Error("No se pudo recuperar el pago de tarjeta.");
    }

    return {
      transaction,
      duplicate,
    };
  } finally {
    await session.endSession();
  }
}