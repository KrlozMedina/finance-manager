import mongoose, { HydratedDocument, Types } from "mongoose";

import { connectDB } from "@/lib/mongodb/connection";

import { AccountModel } from "@/modules/accounts/account.model";
import { TransactionModel } from "@/modules/transactions/transaction.model";
import { LedgerEntryModel } from "@/modules/transactions/ledger-entry.model";

import { LoanModel } from "./loan.model";
import type { Loan } from "./loan.model";
import LoanScheduleModel, {
  type LoanScheduleDocument,
} from "./loan-schedule.model";
import LoanPaymentModel from "./loan-payment.model";
import { CategoryModel } from "@/modules/categories/category.model";
import { LoanPaymentServiceError } from "./loan-payment.errors";
import {
  generateFrenchAmortizationSchedule,
  generateVariablePrincipalSchedule,
} from "./loan-amortization.service";

type AllocationType = "installment" | "principal_prepayment" | "manual";

export interface LoanPaymentAllocationInput {
  allocationType: AllocationType;
  scheduleId?: string | null;
  principalMinor: number;
  interestMinor: number;
  otherChargesMinor: number;
  interestCategoryId?: string | null;
  otherChargesCategoryId?: string | null;
}

export interface RegisterLoanPaymentInput {
  workspaceId: string;
  userId: string;
  loanId: string;
  paymentAccountId: string;
  paymentDate: Date;
  allocations: LoanPaymentAllocationInput[];
  notes?: string | null;
  idempotencyKey?: string | null;
}

const CASH_ACCOUNT_TYPES = [
  "bank",
  "savings",
  "cash",
  "digital_wallet",
] as const;

const FINANCIAL_OBLIGATIONS_CATEGORY_KEY = "financial_obligations";
const FINANCIAL_OBLIGATIONS_CATEGORY_NAME = "Obligaciones financieras";

/**
 * Obtiene o crea la categoría predeterminada para registrar el importe total
 * de los pagos de préstamos por pagar. Debe ejecutarse dentro de la sesión
 * MongoDB del pago para mantener la atomicidad de la operación.
 */
async function getFinancialObligationsCategory(args: {
  workspaceId: Types.ObjectId;
  userId: Types.ObjectId;
  session: mongoose.ClientSession;
}) {
  const { workspaceId, userId, session } = args;

  let category = await CategoryModel.findOne({
    workspaceId,
    key: FINANCIAL_OBLIGATIONS_CATEGORY_KEY,
  }).session(session);

  if (category) {
    if (category.type !== "expense" || category.parentId !== null) {
      throw new LoanPaymentServiceError(
        "La categoría predeterminada «Obligaciones financieras» tiene una configuración incompatible.",
        "PAYMENT_CONFLICT",
        409,
      );
    }

    if (category.status !== "active") {
      throw new LoanPaymentServiceError(
        "La categoría «Obligaciones financieras» está archivada. Actívala antes de registrar pagos.",
        "PAYMENT_CONFLICT",
        409,
      );
    }

    return category;
  }

  // Compatibilidad con una categoría creada manualmente antes de introducir
  // la clave interna. Solo se reutiliza si es una categoría raíz de gastos.
  category = await CategoryModel.findOne({
    workspaceId,
    type: "expense",
    parentId: null,
    name: { $regex: /^Obligaciones financieras$/i },
  }).session(session);

  if (category) {
    if (category.status !== "active") {
      throw new LoanPaymentServiceError(
        "La categoría «Obligaciones financieras» existente está archivada. Actívala antes de registrar pagos.",
        "PAYMENT_CONFLICT",
        409,
      );
    }

    if (category.key && category.key !== FINANCIAL_OBLIGATIONS_CATEGORY_KEY) {
      throw new LoanPaymentServiceError(
        "Ya existe una categoría «Obligaciones financieras» con una clave incompatible.",
        "PAYMENT_CONFLICT",
        409,
      );
    }

    category.key = FINANCIAL_OBLIGATIONS_CATEGORY_KEY;
    await category.save({ session });
    return category;
  }

  const [createdCategory] = await CategoryModel.create(
    [
      {
        workspaceId,
        key: FINANCIAL_OBLIGATIONS_CATEGORY_KEY,
        name: FINANCIAL_OBLIGATIONS_CATEGORY_NAME,
        type: "expense",
        parentId: null,
        icon: "landmark",
        color: "#64748b",
        status: "active",
        createdBy: userId,
      },
    ],
    { session },
  );

  return createdCategory;
}

/**
 * Los pagos manuales solo corresponden a préstamos sin cronograma persistido.
 * La consulta que determina este valor debe ejecutarse dentro de la transacción.
 */
export function assertManualAllocationAllowed(
  hasExistingSchedule: boolean,
): void {
  if (hasExistingSchedule) {
    throw new LoanPaymentServiceError(
      "Los pagos manuales solo están permitidos en préstamos sin cronograma de amortización.",
      "PAYMENT_CONFLICT",
      409,
    );
  }
}

/**
 * Recalcula las cuotas futuras después de un abono extraordinario.
 * Conserva las cuotas pagadas en la nueva versión y cancela las pendientes
 * de la versión anterior. Las cuotas parciales se rechazan explícitamente:
 * no es seguro reconstruirlas sin cambiar la obligación ya iniciada.
 */
async function recalculateScheduleAfterPrincipalPrepayment(args: {
  loan: HydratedDocument<Loan>;
  workspaceId: Types.ObjectId;
  loanId: Types.ObjectId;
  userId: Types.ObjectId;
  previousOutstandingPrincipalMinor: number;
  newOutstandingPrincipalMinor: number;
  session: mongoose.ClientSession;
}): Promise<void> {
  const {
    loan,
    workspaceId,
    loanId,
    userId,
    previousOutstandingPrincipalMinor,
    newOutstandingPrincipalMinor,
    session,
  } = args;

  const currentVersion = loan.currentScheduleVersion ?? 1;
  const currentSchedules = (await LoanScheduleModel.find({
    workspaceId,
    loanId,
    scheduleVersion: currentVersion,
    status: { $ne: "cancelled" },
  })
    .sort({ installmentNumber: 1 })
    .session(session)) as HydratedDocument<LoanScheduleDocument>[];

  // Los préstamos sin cronograma admiten abonos manuales a capital.
  if (currentSchedules.length === 0) return;

  if (currentSchedules.some((schedule) => schedule.status === "partial")) {
    throw new LoanPaymentServiceError(
      "No puedes realizar un abono extraordinario mientras exista una cuota parcial. Completa esa cuota antes de recalcular el cronograma.",
      "PAYMENT_CONFLICT",
      409,
    );
  }

  const paidSchedules = currentSchedules.filter(
    (schedule) => schedule.status === "paid",
  );
  const pendingSchedules = currentSchedules.filter(
    (schedule) => schedule.status === "pending",
  );

  if (pendingSchedules.length === 0) {
    throw new LoanPaymentServiceError(
      "El cronograma no tiene cuotas pendientes para aplicar el abono extraordinario.",
      "PAYMENT_CONFLICT",
      409,
    );
  }

  const scheduledOutstanding = pendingSchedules.reduce(
    (total, schedule) => total + schedule.principalMinor,
    0,
  );

  if (
    !Number.isSafeInteger(scheduledOutstanding) ||
    scheduledOutstanding !== previousOutstandingPrincipalMinor
  ) {
    throw new LoanPaymentServiceError(
      "El capital pendiente del cronograma no coincide con el saldo del préstamo. No se puede recalcular con seguridad.",
      "PAYMENT_CONFLICT",
      409,
    );
  }

  const nextVersion = currentVersion + 1;
  if (!Number.isSafeInteger(nextVersion)) {
    throw new LoanPaymentServiceError(
      "Se alcanzó el límite de versiones del cronograma.",
      "PAYMENT_CONFLICT",
      409,
    );
  }

  const firstPendingDate = pendingSchedules[0].dueDate;
  let generatedItems: ReturnType<typeof generateFrenchAmortizationSchedule> =
    [];

  try {
    if (newOutstandingPrincipalMinor > 0) {
      const amortizationInput = {
        principalMinor: newOutstandingPrincipalMinor,
        interestRateEa: loan.interestRate,
        installmentCount: pendingSchedules.length,
        paymentFrequency: loan.paymentFrequency,
        firstPaymentDate: firstPendingDate,
      };

      if (loan.amortizationMethod === "french") {
        generatedItems = generateFrenchAmortizationSchedule(amortizationInput);
      } else {
        const weights = pendingSchedules.map(
          (schedule) => schedule.principalMinor,
        );
        const totalWeight = weights.reduce(
          (total, amount) => total + amount,
          0,
        );
        const exactShares = weights.map(
          (weight: number) =>
            (newOutstandingPrincipalMinor * weight) / totalWeight,
        );
        const principalPayments = exactShares.map(Math.floor);
        let remainder =
          newOutstandingPrincipalMinor -
          principalPayments.reduce((total, amount) => total + amount, 0);

        const remainderOrder = exactShares
          .map((share: number, index: number) => ({
            index,
            fraction: share - Math.floor(share),
          }))
          .sort(
            (
              a: { index: number; fraction: number },
              b: { index: number; fraction: number },
            ) => b.fraction - a.fraction || a.index - b.index,
          );

        for (let index = 0; remainder > 0; index += 1, remainder -= 1) {
          principalPayments[remainderOrder[index].index] += 1;
        }

        generatedItems = generateVariablePrincipalSchedule({
          ...amortizationInput,
          principalPaymentsMinor: principalPayments,
        });
      }
    }
  } catch (error) {
    throw new LoanPaymentServiceError(
      error instanceof Error
        ? `No se pudo recalcular el cronograma: ${error.message}`
        : "No se pudo recalcular el cronograma.",
      "PAYMENT_CONFLICT",
      409,
    );
  }

  // Las fechas y cargos contractuales existentes se mantienen. Solo se
  // recalculan capital e intereses de las cuotas futuras.
  let balance = newOutstandingPrincipalMinor;
  const futureDocuments = generatedItems.map((item, index) => {
    const originalSchedule = pendingSchedules[index];
    balance -= item.principalMinor;

    return {
      workspaceId,
      loanId,
      installmentNumber: originalSchedule.installmentNumber,
      scheduleVersion: nextVersion,
      dueDate: originalSchedule.dueDate,
      principalMinor: item.principalMinor,
      interestMinor: item.interestMinor,
      otherChargesMinor: originalSchedule.otherChargesMinor,
      principalPaidMinor: 0,
      interestPaidMinor: 0,
      otherChargesPaidMinor: 0,
      balanceAfterMinor: balance,
      status: "pending" as const,
      notes: originalSchedule.notes ?? null,
      createdBy: originalSchedule.createdBy ?? userId,
    };
  });

  const paidDocuments = paidSchedules.map((schedule) => ({
    workspaceId,
    loanId,
    installmentNumber: schedule.installmentNumber,
    scheduleVersion: nextVersion,
    dueDate: schedule.dueDate,
    principalMinor: schedule.principalMinor,
    interestMinor: schedule.interestMinor,
    otherChargesMinor: schedule.otherChargesMinor,
    principalPaidMinor: schedule.principalPaidMinor,
    interestPaidMinor: schedule.interestPaidMinor,
    otherChargesPaidMinor: schedule.otherChargesPaidMinor,
    balanceAfterMinor: schedule.balanceAfterMinor,
    status: "paid" as const,
    notes: schedule.notes ?? null,
    createdBy: schedule.createdBy ?? userId,
  }));

  await LoanScheduleModel.updateMany(
    {
      workspaceId,
      loanId,
      scheduleVersion: currentVersion,
      status: "pending",
    },
    { $set: { status: "cancelled" } },
    { session },
  );

  await LoanScheduleModel.insertMany([...paidDocuments, ...futureDocuments], {
    session,
    ordered: true,
  });

  loan.currentScheduleVersion = nextVersion;
}

function assertObjectId(value: string, field: string): void {
  if (!Types.ObjectId.isValid(value)) {
    throw new LoanPaymentServiceError(
      `${field} no es un identificador válido.`,
      "VALIDATION_ERROR",
      400,
    );
  }
}

function assertPositiveInteger(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new LoanPaymentServiceError(
      `${field} debe ser un entero positivo.`,
      "VALIDATION_ERROR",
      400,
    );
  }
}

function assertNonNegativeInteger(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new LoanPaymentServiceError(
      `${field} debe ser un entero no negativo.`,
      "VALIDATION_ERROR",
      400,
    );
  }
}

function normalizeAllocations(
  allocations: Array<{
    allocationType: AllocationType;
    scheduleId?: string | Types.ObjectId | null;
    principalMinor: number;
    interestMinor: number;
    otherChargesMinor: number;
    interestCategoryId?: string | Types.ObjectId | null;
    otherChargesCategoryId?: string | Types.ObjectId | null;
  }>,
) {
  return allocations
    .map((allocation) => ({
      allocationType: allocation.allocationType,
      scheduleId: allocation.scheduleId?.toString() ?? null,
      principalMinor: allocation.principalMinor,
      interestMinor: allocation.interestMinor,
      otherChargesMinor: allocation.otherChargesMinor,
      interestCategoryId: allocation.interestCategoryId?.toString() ?? null,
      otherChargesCategoryId:
        allocation.otherChargesCategoryId?.toString() ?? null,
    }))
    .sort((a, b) =>
      `${a.allocationType}:${a.scheduleId ?? ""}`.localeCompare(
        `${b.allocationType}:${b.scheduleId ?? ""}`,
      ),
    );
}

function isIdempotencyDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;

  const mongoError = error as {
    code?: number;
    keyPattern?: Record<string, unknown>;
    message?: string;
  };

  if (mongoError.code !== 11000) return false;

  const keys = Object.keys(mongoError.keyPattern ?? {}).sort();
  if (
    keys.length === 2 &&
    keys[0] === "idempotencyKey" &&
    keys[1] === "workspaceId"
  ) {
    return true;
  }

  // Algunas versiones/controladores no exponen keyPattern.
  // En ese caso solo aceptamos el nombre exacto del índice esperado.
  return Boolean(
    mongoError.message?.includes("workspaceId_1_idempotencyKey_1"),
  );
}

export async function registerLoanPayment(input: RegisterLoanPaymentInput) {
  const {
    workspaceId,
    userId,
    loanId,
    paymentAccountId,
    paymentDate,
    allocations,
    notes,
    idempotencyKey,
  } = input;

  // ------------------------------------------------------------
  // Validaciones iniciales
  // ------------------------------------------------------------

  assertObjectId(workspaceId, "Workspace");
  assertObjectId(userId, "Usuario");
  assertObjectId(loanId, "Préstamo");
  assertObjectId(paymentAccountId, "Cuenta de pago");

  if (!(paymentDate instanceof Date) || Number.isNaN(paymentDate.getTime())) {
    throw new LoanPaymentServiceError(
      "La fecha del pago no es válida.",
      "VALIDATION_ERROR",
      400,
    );
  }

  if (!Array.isArray(allocations) || allocations.length === 0) {
    throw new LoanPaymentServiceError(
      "Debes indicar al menos una asignación.",
      "VALIDATION_ERROR",
      400,
    );
  }

  if (
    idempotencyKey &&
    (idempotencyKey.trim().length === 0 || idempotencyKey.length > 128)
  ) {
    throw new LoanPaymentServiceError(
      "La clave de idempotencia no es válida.",
      "VALIDATION_ERROR",
      400,
    );
  }

  let totalPaymentMinor = 0;
  let totalPrincipalMinor = 0;

  const scheduleIds = new Set<string>();

  for (const allocation of allocations) {
    assertNonNegativeInteger(allocation.principalMinor, "El capital");
    assertNonNegativeInteger(allocation.interestMinor, "Los intereses");
    assertNonNegativeInteger(allocation.otherChargesMinor, "Los otros cargos");

    const allocationTotal =
      allocation.principalMinor +
      allocation.interestMinor +
      allocation.otherChargesMinor;

    assertPositiveInteger(allocationTotal, "La asignación");

    if (!Number.isSafeInteger(totalPaymentMinor + allocationTotal)) {
      throw new LoanPaymentServiceError(
        "El importe total supera el límite permitido.",
        "VALIDATION_ERROR",
        400,
      );
    }

    if (
      !Number.isSafeInteger(totalPrincipalMinor + allocation.principalMinor)
    ) {
      throw new LoanPaymentServiceError(
        "El importe total de capital supera el límite permitido.",
        "VALIDATION_ERROR",
        400,
      );
    }

    totalPaymentMinor += allocationTotal;
    totalPrincipalMinor += allocation.principalMinor;

    const hasInterestCategory = Boolean(allocation.interestCategoryId);
    const hasChargesCategory = Boolean(allocation.otherChargesCategoryId);

    if (allocation.interestMinor > 0 && !hasInterestCategory) {
      throw new LoanPaymentServiceError(
        "Debes asignar una categoría a los intereses.",
        "VALIDATION_ERROR",
        400,
      );
    }

    if (allocation.interestMinor === 0 && hasInterestCategory) {
      throw new LoanPaymentServiceError(
        "No puedes asignar una categoría a intereses con importe cero.",
        "VALIDATION_ERROR",
        400,
      );
    }

    if (allocation.otherChargesMinor > 0 && !hasChargesCategory) {
      throw new LoanPaymentServiceError(
        "Debes asignar una categoría a los otros cargos.",
        "VALIDATION_ERROR",
        400,
      );
    }

    if (allocation.otherChargesMinor === 0 && hasChargesCategory) {
      throw new LoanPaymentServiceError(
        "No puedes asignar una categoría a cargos con importe cero.",
        "VALIDATION_ERROR",
        400,
      );
    }

    if (hasInterestCategory) {
      assertObjectId(allocation.interestCategoryId!, "Categoría de intereses");
    }

    if (hasChargesCategory) {
      assertObjectId(allocation.otherChargesCategoryId!, "Categoría de cargos");
    }

    if (allocation.allocationType === "installment") {
      if (!allocation.scheduleId) {
        throw new LoanPaymentServiceError(
          "Una asignación de cuota requiere un scheduleId.",
          "VALIDATION_ERROR",
          400,
        );
      }

      assertObjectId(allocation.scheduleId, "Cuota");

      if (scheduleIds.has(allocation.scheduleId)) {
        throw new LoanPaymentServiceError(
          "No puedes asignar dos veces el mismo pago a una cuota.",
          "VALIDATION_ERROR",
          400,
        );
      }

      scheduleIds.add(allocation.scheduleId);
    } else if (allocation.allocationType === "principal_prepayment") {
      if (
        allocation.scheduleId ||
        allocation.principalMinor <= 0 ||
        allocation.interestMinor !== 0 ||
        allocation.otherChargesMinor !== 0 ||
        hasInterestCategory ||
        hasChargesCategory
      ) {
        throw new LoanPaymentServiceError(
          "Un abono extraordinario debe aplicarse únicamente a capital, sin cuota ni categorías asociadas.",
          "VALIDATION_ERROR",
          400,
        );
      }
    } else if (allocation.allocationType === "manual") {
      if (allocation.scheduleId) {
        throw new LoanPaymentServiceError(
          "Un pago manual no puede estar vinculado a una cuota.",
          "VALIDATION_ERROR",
          400,
        );
      }
    } else {
      throw new LoanPaymentServiceError(
        "El tipo de asignación no es válido.",
        "VALIDATION_ERROR",
        400,
      );
    }
  }

  const hasPrincipalPrepayment = allocations.some(
    (allocation) => allocation.allocationType === "principal_prepayment",
  );

  if (hasPrincipalPrepayment && allocations.length > 1) {
    throw new LoanPaymentServiceError(
      "Un abono extraordinario a capital debe registrarse como una operación independiente.",
      "VALIDATION_ERROR",
      400,
    );
  }

  await connectDB();

  const session = await mongoose.startSession();

  try {
    const result = await session.withTransaction(async () => {
      const workspaceObjectId = new Types.ObjectId(workspaceId);
      const userObjectId = new Types.ObjectId(userId);
      const loanObjectId = new Types.ObjectId(loanId);
      const paymentAccountObjectId = new Types.ObjectId(paymentAccountId);

      // --------------------------------------------------------
      // Idempotencia
      // --------------------------------------------------------

      if (idempotencyKey) {
        const existingTransaction = await TransactionModel.findOne({
          workspaceId: workspaceObjectId,
          idempotencyKey: idempotencyKey.trim(),
        }).session(session);

        if (existingTransaction) {
          const existingLoan = await LoanModel.findOne({
            _id: loanObjectId,
            workspaceId: workspaceObjectId,
          }).session(session);

          const expectedTransactionType =
            existingLoan?.type === "payable"
              ? "loan_repayment"
              : "debt_payment";

          if (
            !existingLoan ||
            existingTransaction.loanId?.toString() !==
              loanObjectId.toString() ||
            existingTransaction.type !== expectedTransactionType
          ) {
            throw new LoanPaymentServiceError(
              "La clave de idempotencia ya fue utilizada en otra operación.",
              "IDEMPOTENCY_CONFLICT",
              409,
            );
          }

          const existingPayment = await LoanPaymentModel.findOne({
            transactionId: existingTransaction._id,
            workspaceId: workspaceObjectId,
            loanId: loanObjectId,
          }).session(session);

          if (!existingPayment) {
            throw new LoanPaymentServiceError(
              "Existe una transacción previa sin su registro de pago asociado.",
              "IDEMPOTENCY_CONFLICT",
              409,
            );
          }

          const sameRequest =
            existingTransaction.accountId.toString() ===
              paymentAccountObjectId.toString() &&
            existingTransaction.amountMinor === totalPaymentMinor &&
            existingTransaction.currency === existingLoan.currency &&
            existingTransaction.createdBy.toString() ===
              userObjectId.toString() &&
            existingTransaction.deletedAt === null &&
            existingTransaction.date.getTime() === paymentDate.getTime() &&
            (existingTransaction.notes ?? null) === (notes?.trim() || null) &&
            JSON.stringify(
              normalizeAllocations(existingPayment.allocations),
            ) === JSON.stringify(normalizeAllocations(allocations));

          if (!sameRequest) {
            throw new LoanPaymentServiceError(
              "La clave de idempotencia ya fue utilizada con datos diferentes.",
              "IDEMPOTENCY_CONFLICT",
              409,
            );
          }

          return {
            transaction: existingTransaction,
            payment: existingPayment,
            loan: existingLoan,
          };
        }
      }

      // --------------------------------------------------------
      // Obtener préstamo
      // --------------------------------------------------------

      const loan = await LoanModel.findOne({
        _id: loanObjectId,
        workspaceId: workspaceObjectId,
        status: "active",
      }).session(session);

      if (!loan) {
        throw new LoanPaymentServiceError(
          "El préstamo no existe, no está activo o no pertenece al workspace.",
          "LOAN_NOT_FOUND",
          404,
        );
      }

      // Serializa todos los pagos con cancelLoan, incluidos los pagos
      // que solo contienen intereses u otros cargos.
      const lockResult = await AccountModel.updateOne(
        {
          _id: loan.accountId,
          workspaceId: workspaceObjectId,
          status: "active",
        },
        { $inc: { loanAssociationVersion: 1 } },
        { session },
      );

      if (lockResult.modifiedCount !== 1) {
        throw new LoanPaymentServiceError(
          "No se pudo bloquear la cuenta del préstamo. Inténtalo nuevamente.",
          "PAYMENT_CONFLICT",
          409,
        );
      }

      // La categoría general se utiliza solo para préstamos por pagar.
      // Se obtiene dentro de la misma transacción que registra el pago.
      const financialObligationsCategory =
        loan.type === "payable"
          ? await getFinancialObligationsCategory({
              workspaceId: workspaceObjectId,
              userId: userObjectId,
              session,
            })
          : null;

      // --------------------------------------------------------
      // Impedir pagos manuales si existe un cronograma persistido
      // --------------------------------------------------------

      const hasManualAllocation = allocations.some(
        (allocation) => allocation.allocationType === "manual",
      );

      if (hasManualAllocation) {
        const existingSchedule = await LoanScheduleModel.findOne({
          workspaceId: workspaceObjectId,
          loanId: loanObjectId,
        })
          .select("_id")
          .session(session);

        assertManualAllocationAllowed(Boolean(existingSchedule));
      }

      // --------------------------------------------------------
      // Validar categorías contables
      // --------------------------------------------------------

      const expectedCategoryType =
        loan.type === "payable" ? "expense" : "income";

      const categoryIds = [
        ...new Set(
          allocations
            .flatMap((allocation) => [
              allocation.interestCategoryId,
              allocation.otherChargesCategoryId,
            ])
            .filter((id): id is string => Boolean(id)),
        ),
      ];

      const categories = categoryIds.length
        ? await CategoryModel.find({
            _id: {
              $in: categoryIds.map((id) => new Types.ObjectId(id)),
            },
            workspaceId: workspaceObjectId,
            type: expectedCategoryType,
            status: "active",
          })
            .select("_id")
            .session(session)
        : [];

      if (categories.length !== categoryIds.length) {
        throw new LoanPaymentServiceError(
          "Una o más categorías no existen, no están activas o no corresponden al tipo de movimiento del préstamo.",
          "VALIDATION_ERROR",
          400,
        );
      }

      if (totalPrincipalMinor > loan.outstandingPrincipalMinor) {
        throw new LoanPaymentServiceError(
          "El abono a capital supera el saldo pendiente del préstamo.",
          "PAYMENT_CONFLICT",
          409,
        );
      }

      // --------------------------------------------------------
      // Validar cuenta de pago
      // --------------------------------------------------------

      const paymentAccount = await AccountModel.findOne({
        _id: paymentAccountObjectId,
        workspaceId: workspaceObjectId,
        status: "active",
        type: { $in: CASH_ACCOUNT_TYPES },
        currency: loan.currency,
        $or: [{ visibility: "shared" }, { createdBy: userObjectId }],
      }).session(session);

      if (!paymentAccount) {
        throw new LoanPaymentServiceError(
          "La cuenta de pago no existe, no está activa o no coincide con la moneda del préstamo.",
          "ACCOUNT_NOT_FOUND",
          404,
        );
      }

      // --------------------------------------------------------
      // Validar cuotas y sus importes pendientes
      // --------------------------------------------------------

      const validatedAllocations: Array<{
        allocationType: AllocationType;
        scheduleId: Types.ObjectId | null;
        principalMinor: number;
        interestMinor: number;
        otherChargesMinor: number;
        interestCategoryId: Types.ObjectId | null;
        otherChargesCategoryId: Types.ObjectId | null;
      }> = [];

      for (const allocation of allocations) {
        if (allocation.allocationType === "principal_prepayment") {
          validatedAllocations.push({
            allocationType: "principal_prepayment" as const,
            scheduleId: null,
            principalMinor: allocation.principalMinor,
            interestMinor: 0,
            otherChargesMinor: 0,
            interestCategoryId: null,
            otherChargesCategoryId: null,
          });

          continue;
        }

        if (allocation.allocationType === "manual") {
          if (allocation.scheduleId) {
            throw new LoanPaymentServiceError(
              "Un pago manual no puede estar vinculado a una cuota.",
              "VALIDATION_ERROR",
              400,
            );
          }

          validatedAllocations.push({
            allocationType: "manual" as const,
            scheduleId: null,
            principalMinor: allocation.principalMinor,
            interestMinor: allocation.interestMinor,
            otherChargesMinor: allocation.otherChargesMinor,
            interestCategoryId: allocation.interestCategoryId
              ? new Types.ObjectId(allocation.interestCategoryId)
              : null,
            otherChargesCategoryId: allocation.otherChargesCategoryId
              ? new Types.ObjectId(allocation.otherChargesCategoryId)
              : null,
          });

          continue;
        }

        const schedule = await LoanScheduleModel.findOne({
          _id: new Types.ObjectId(allocation.scheduleId!),
          workspaceId: workspaceObjectId,
          loanId: loanObjectId,
          status: { $in: ["pending", "partial"] },
        }).session(session);

        if (!schedule) {
          throw new LoanPaymentServiceError(
            `La cuota ${allocation.scheduleId} no existe o ya fue pagada.`,
            "SCHEDULE_NOT_FOUND",
            404,
          );
        }

        const pendingPrincipal =
          schedule.principalMinor - schedule.principalPaidMinor;

        const pendingInterest =
          schedule.interestMinor - schedule.interestPaidMinor;

        const pendingCharges =
          schedule.otherChargesMinor - schedule.otherChargesPaidMinor;

        if (
          allocation.principalMinor > pendingPrincipal ||
          allocation.interestMinor > pendingInterest ||
          allocation.otherChargesMinor > pendingCharges
        ) {
          throw new LoanPaymentServiceError(
            `La asignación supera los importes pendientes de la cuota ${schedule.installmentNumber}.`,
            "PAYMENT_CONFLICT",
            409,
          );
        }

        validatedAllocations.push({
          allocationType: "installment" as const,
          scheduleId: schedule._id,
          principalMinor: allocation.principalMinor,
          interestMinor: allocation.interestMinor,
          otherChargesMinor: allocation.otherChargesMinor,
          interestCategoryId: allocation.interestCategoryId
            ? new Types.ObjectId(allocation.interestCategoryId)
            : null,
          otherChargesCategoryId: allocation.otherChargesCategoryId
            ? new Types.ObjectId(allocation.otherChargesCategoryId)
            : null,
        });

        // Actualizar importes pagados de la cuota.
        schedule.principalPaidMinor += allocation.principalMinor;
        schedule.interestPaidMinor += allocation.interestMinor;
        schedule.otherChargesPaidMinor += allocation.otherChargesMinor;

        const scheduledTotal =
          schedule.principalMinor +
          schedule.interestMinor +
          schedule.otherChargesMinor;

        const paidTotal =
          schedule.principalPaidMinor +
          schedule.interestPaidMinor +
          schedule.otherChargesPaidMinor;

        schedule.status =
          paidTotal === scheduledTotal
            ? "paid"
            : paidTotal > 0
              ? "partial"
              : "pending";

        await schedule.save({ session });
      }

      // --------------------------------------------------------
      // Actualizar saldo pendiente del préstamo
      // --------------------------------------------------------

      const previousOutstandingPrincipal = loan.outstandingPrincipalMinor;
      const newOutstandingPrincipal =
        previousOutstandingPrincipal - totalPrincipalMinor;

      if (hasPrincipalPrepayment) {
        await recalculateScheduleAfterPrincipalPrepayment({
          loan,
          workspaceId: workspaceObjectId,
          loanId: loanObjectId,
          userId: userObjectId,
          previousOutstandingPrincipalMinor: previousOutstandingPrincipal,
          newOutstandingPrincipalMinor: newOutstandingPrincipal,
          session,
        });
      }

      loan.outstandingPrincipalMinor = newOutstandingPrincipal;

      if (newOutstandingPrincipal === 0) {
        loan.status = "paid";
      }

      await loan.save({ session });

      // --------------------------------------------------------
      // Crear transacción financiera
      // --------------------------------------------------------

      const transactionType =
        loan.type === "payable" ? "loan_repayment" : "debt_payment";

      const accountingEntries: Array<{
        categoryId: Types.ObjectId;
        type: "income" | "expense";
        amountMinor: number;
        concept: "interest" | "other_charges";
        scheduleId: Types.ObjectId | null;
      }> = validatedAllocations.flatMap((allocation) => {
        const entries: Array<{
          categoryId: Types.ObjectId;
          type: "income" | "expense";
          amountMinor: number;
          concept: "interest" | "other_charges";
          scheduleId: Types.ObjectId | null;
        }> = [];

        if (allocation.interestMinor > 0 && allocation.interestCategoryId) {
          entries.push({
            categoryId: allocation.interestCategoryId,
            type: loan.type === "payable" ? "expense" : "income",
            amountMinor: allocation.interestMinor,
            concept: "interest",
            scheduleId: allocation.scheduleId,
          });
        }

        if (
          allocation.otherChargesMinor > 0 &&
          allocation.otherChargesCategoryId
        ) {
          entries.push({
            categoryId: allocation.otherChargesCategoryId,
            type: loan.type === "payable" ? "expense" : "income",
            amountMinor: allocation.otherChargesMinor,
            concept: "other_charges",
            scheduleId: allocation.scheduleId,
          });
        }

        return entries;
      });

      const [transaction] = await TransactionModel.create(
        [
          {
            workspaceId: workspaceObjectId,
            accountId: paymentAccountObjectId,
            loanId: loanObjectId,
            type: transactionType,
            description:
              loan.type === "payable"
                ? `Pago del préstamo: ${loan.name}`
                : `Cobro del préstamo: ${loan.name}`,
            date: paymentDate,
            amountMinor: totalPaymentMinor,
            currency: loan.currency,
            categoryId: financialObligationsCategory?._id ?? null,
            accountingEntries,
            status: "confirmed",
            idempotencyKey: idempotencyKey?.trim() || null,
            notes: notes?.trim() || null,
            createdBy: userObjectId,
            deletedAt: null,
            deletedBy: null,
          },
        ],
        { session },
      );

      // --------------------------------------------------------
      // Registrar asignación del pago
      // --------------------------------------------------------

      const [payment] = await LoanPaymentModel.create(
        [
          {
            workspaceId: workspaceObjectId,
            loanId: loanObjectId,
            transactionId: transaction._id,
            allocations: validatedAllocations,
            paymentDate,
            createdBy: userObjectId,
          },
        ],
        { session },
      );

      // --------------------------------------------------------
      // Registrar movimientos contables
      // --------------------------------------------------------

      const cashMovement =
        loan.type === "payable" ? -totalPaymentMinor : totalPaymentMinor;

      const loanMovement =
        loan.type === "payable" ? totalPrincipalMinor : -totalPrincipalMinor;

      const cashLedgerType =
        loan.type === "payable" ? "transfer_out" : "transfer_in";

      const loanLedgerType =
        loan.type === "payable" ? "loan_repayment" : "debt_payment";

      const ledgerEntries = [];

      // Movimiento de la cuenta de efectivo.
      ledgerEntries.push({
        workspaceId: workspaceObjectId,
        transactionId: transaction._id,
        accountId: paymentAccountObjectId,
        type: cashLedgerType,
        amountMinor: cashMovement,
        currency: loan.currency,
        effectiveAt: paymentDate,
        reversalOf: null,
        createdBy: userObjectId,
      });

      // Movimiento de capital de la cuenta del préstamo.
      // No se registra si el pago solo contiene intereses/cargos.
      if (totalPrincipalMinor > 0) {
        ledgerEntries.push({
          workspaceId: workspaceObjectId,
          transactionId: transaction._id,
          accountId: loan.accountId,
          type: loanLedgerType,
          amountMinor: loanMovement,
          currency: loan.currency,
          effectiveAt: paymentDate,
          reversalOf: null,
          createdBy: userObjectId,
        });
      }

      await LedgerEntryModel.insertMany(ledgerEntries, {
        session,
        ordered: true,
      });

      return {
        transaction,
        payment,
        loan,
      };
    });

    if (!result) {
      throw new Error("No se pudo registrar el pago.");
    }

    return result;
  } catch (error) {
    // Recuperar únicamente conflictos del índice de idempotencia.
    // El withTransaction ya abortó antes de llegar a este bloque.
    if (!idempotencyKey || !isIdempotencyDuplicateKeyError(error)) {
      throw error;
    }

    const normalizedKey = idempotencyKey.trim();
    const workspaceObjectId = new Types.ObjectId(workspaceId);
    const userObjectId = new Types.ObjectId(userId);
    const loanObjectId = new Types.ObjectId(loanId);
    const paymentAccountObjectId = new Types.ObjectId(paymentAccountId);

    const existingTransaction = await TransactionModel.findOne({
      workspaceId: workspaceObjectId,
      idempotencyKey: normalizedKey,
    });

    if (!existingTransaction) {
      // No convertir un E11000 ajeno o una inconsistencia en éxito.
      throw error;
    }

    const [existingLoan, existingPayment] = await Promise.all([
      LoanModel.findOne({
        _id: loanObjectId,
        workspaceId: workspaceObjectId,
      }),
      LoanPaymentModel.findOne({
        transactionId: existingTransaction._id,
        workspaceId: workspaceObjectId,
        loanId: loanObjectId,
      }),
    ]);

    const expectedTransactionType =
      existingLoan?.type === "payable" ? "loan_repayment" : "debt_payment";

    if (
      !existingLoan ||
      !existingPayment ||
      existingTransaction.loanId?.toString() !== loanObjectId.toString() ||
      existingTransaction.type !== expectedTransactionType
    ) {
      throw new LoanPaymentServiceError(
        "La clave de idempotencia ya fue utilizada en otra operación o el pago asociado está incompleto.",
        "IDEMPOTENCY_CONFLICT",
        409,
      );
    }

    const sameRequest =
      existingTransaction.accountId.toString() ===
        paymentAccountObjectId.toString() &&
      existingTransaction.amountMinor === totalPaymentMinor &&
      existingTransaction.currency === existingLoan.currency &&
      existingTransaction.createdBy.toString() === userObjectId.toString() &&
      existingTransaction.deletedAt === null &&
      existingTransaction.date.getTime() === paymentDate.getTime() &&
      (existingTransaction.notes ?? null) === (notes?.trim() || null) &&
      JSON.stringify(normalizeAllocations(existingPayment.allocations)) ===
        JSON.stringify(normalizeAllocations(allocations));

    if (!sameRequest) {
      throw new LoanPaymentServiceError(
        "La clave de idempotencia ya fue utilizada con datos diferentes.",
        "IDEMPOTENCY_CONFLICT",
        409,
      );
    }

    return {
      transaction: existingTransaction,
      payment: existingPayment,
      loan: existingLoan,
    };
  } finally {
    await session.endSession();
  }
}
