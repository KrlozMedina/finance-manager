import mongoose, { Types } from "mongoose";

import { connectDB } from "@/lib/mongodb/connection";

import { AccountModel } from "@/modules/accounts/account.model";
import { LoanModel } from "./loan.model";
import LoanScheduleModel from "./loan-schedule.model";
import LoanPaymentModel from "./loan-payment.model";

import { TransactionModel } from "@/modules/transactions/transaction.model";
import { LedgerEntryModel } from "@/modules/transactions/ledger-entry.model";
import {
  ensureFinancialObligationsCategory,
  ensureLoansReceivableCategory,
} from "@/modules/categories/category.defaults";

import {
  generateFrenchAmortizationSchedule,
  generateVariablePrincipalSchedule,
} from "./loan-amortization.service";

import { syncLoanBudgets } from "@/modules/budgets/budget-loan-sync.service";

type LoanType = "payable" | "receivable";
type LoanOrigin = "new_disbursement" | "existing_balance";
type AmortizationMethod = "french" | "variable_principal";
type PaymentFrequency = "weekly" | "biweekly" | "monthly" | "quarterly";

export interface CreateLoanInput {
  workspaceId: string;
  userId: string;

  type: LoanType;
  origin: LoanOrigin;

  name: string;
  counterparty: string;

  accountId: string;
  disbursementAccountId?: string | null;

  principalMinor: number;
  otherChargesMinor?: number;
  currency: string;
  interestRate: string;

  amortizationMethod: AmortizationMethod;
  paymentFrequency: PaymentFrequency;

  installmentCount?: number | null;
  firstPaymentDate?: Date | null;
  principalPaymentsMinor?: number[];

  startDate: Date;
  dueDate?: Date | null;
  notes?: string | null;
}

export interface CreateLoanResult {
  loan: unknown;
  schedules: unknown[];
  transaction: unknown | null;
}

export class LoanServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400,
  ) {
    super(message);
    this.name = "LoanServiceError";
  }
}

const CASH_ACCOUNT_TYPES = [
  "bank",
  "savings",
  "cash",
  "digital_wallet",
] as const;

function isValidObjectId(value: string): boolean {
  return Types.ObjectId.isValid(value);
}

function assertValidDate(value: Date, field: string): void {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new LoanServiceError(`${field} no es una fecha válida.`);
  }
}

/**
 * Devuelve la fecha calendario correspondiente a una fecha/hora en Colombia.
 * Se usa para comparar vencimientos y cuotas sin que la hora UTC altere el día.
 */
function getBogotaDateKey(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);

  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );

  return `${values.year}-${values.month}-${values.day}`;
}

function isBogotaCalendarDateBefore(left: Date, right: Date): boolean {
  return getBogotaDateKey(left) < getBogotaDateKey(right);
}

function assertPositiveSafeInteger(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new LoanServiceError(
      `${field} debe ser un entero seguro mayor que cero.`,
    );
  }
}

function assertNonNegativeSafeInteger(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new LoanServiceError(
      `${field} debe ser un entero seguro mayor o igual que cero.`,
    );
  }
}

/**
 * Comprueba que el saldo contable represente exactamente el capital pendiente
 * de los préstamos activos asociados más el préstamo que se va a vincular.
 *
 * Convención del ledger:
 * - payable / loan_liability: saldo negativo.
 * - receivable / loan_receivable: saldo positivo.
 */
export function assertExistingLoanBalanceMatches(input: {
  type: LoanType;
  ledgerBalanceMinor: number;
  associatedOutstandingMinor: number;
  newPrincipalMinor: number;
}): void {
  const {
    type,
    ledgerBalanceMinor,
    associatedOutstandingMinor,
    newPrincipalMinor,
  } = input;

  if (
    !Number.isSafeInteger(ledgerBalanceMinor) ||
    !Number.isSafeInteger(associatedOutstandingMinor) ||
    associatedOutstandingMinor < 0 ||
    !Number.isSafeInteger(newPrincipalMinor) ||
    newPrincipalMinor <= 0
  ) {
    throw new LoanServiceError(
      "No se pudo validar el saldo contable de la cuenta.",
      409,
    );
  }

  const totalOutstandingMinor = associatedOutstandingMinor + newPrincipalMinor;

  if (!Number.isSafeInteger(totalOutstandingMinor)) {
    throw new LoanServiceError(
      "El capital pendiente supera el límite de enteros seguros.",
      409,
    );
  }

  const expectedLedgerBalanceMinor =
    type === "payable" ? -totalOutstandingMinor : totalOutstandingMinor;

  if (ledgerBalanceMinor !== expectedLedgerBalanceMinor) {
    throw new LoanServiceError(
      "No se puede asociar el préstamo: el saldo contable de la cuenta no coincide exactamente con el capital pendiente de los préstamos asociados.",
      409,
    );
  }
}

function generateSchedule(input: {
  principalMinor: number;
  interestRate: string;
  installmentCount: number;
  paymentFrequency: PaymentFrequency;
  firstPaymentDate: Date;
  amortizationMethod: AmortizationMethod;
  principalPaymentsMinor?: number[];
}) {
  const amortizationInput = {
    principalMinor: input.principalMinor,
    interestRateEa: input.interestRate,
    installmentCount: input.installmentCount,
    paymentFrequency: input.paymentFrequency,
    firstPaymentDate: input.firstPaymentDate,
  };

  if (input.amortizationMethod === "french") {
    if (input.principalPaymentsMinor !== undefined) {
      throw new LoanServiceError(
        "El sistema francés no admite abonos de capital definidos manualmente.",
      );
    }

    try {
      return generateFrenchAmortizationSchedule(amortizationInput);
    } catch (error) {
      if (error instanceof LoanServiceError) throw error;

      throw new LoanServiceError(
        error instanceof Error
          ? error.message
          : "No se pudo generar el cronograma de amortización.",
      );
    }
  }

  if (!input.principalPaymentsMinor) {
    throw new LoanServiceError(
      "Debes indicar los abonos a capital para cada cuota.",
    );
  }

  try {
    return generateVariablePrincipalSchedule({
      ...amortizationInput,
      principalPaymentsMinor: input.principalPaymentsMinor,
    });
  } catch (error) {
    if (error instanceof LoanServiceError) throw error;

    throw new LoanServiceError(
      error instanceof Error
        ? error.message
        : "No se pudo generar el cronograma de amortización.",
    );
  }
}


export interface UpdateLoanInput {
  workspaceId: string;
  loanId: string;
  name?: string;
  counterparty?: string;
  notes?: string | null;
  otherChargesMinor?: number;
}

/**
 * Actualiza datos descriptivos y el cargo contractual por cuota.
 * Solo modifica cuotas pendientes o parciales de la versión vigente.
 * Los importes ya pagados y las cuotas pagadas/canceladas permanecen intactos.
 */
export async function updateLoan(input: UpdateLoanInput): Promise<unknown> {
  const { workspaceId, loanId } = input;

  if (!isValidObjectId(workspaceId) || !isValidObjectId(loanId)) {
    throw new LoanServiceError("El espacio de trabajo o el préstamo no es válido.");
  }

  const updates: Record<string, string | null> = {};

  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name.length < 2 || name.length > 120) {
      throw new LoanServiceError("El nombre debe tener entre 2 y 120 caracteres.");
    }
    updates.name = name;
  }

  if (input.counterparty !== undefined) {
    const counterparty = input.counterparty.trim();
    if (!counterparty || counterparty.length > 120) {
      throw new LoanServiceError("La contraparte debe tener entre 1 y 120 caracteres.");
    }
    updates.counterparty = counterparty;
  }

  if (input.notes !== undefined) {
    const notes = input.notes?.trim() ?? "";
    if (notes.length > 1000) {
      throw new LoanServiceError("Las notas no pueden superar los 1000 caracteres.");
    }
    updates.notes = notes || null;
  }

  if (input.otherChargesMinor !== undefined) {
    assertNonNegativeSafeInteger(
      input.otherChargesMinor,
      "Los otros cargos por cuota",
    );
  }

  if (Object.keys(updates).length === 0 && input.otherChargesMinor === undefined) {
    throw new LoanServiceError("Debes indicar al menos un campo para actualizar.");
  }

  await connectDB();
  const session = await mongoose.startSession();

  try {
    let updatedLoan: unknown = null;

    await session.withTransaction(async () => {
      const workspaceObjectId = new Types.ObjectId(workspaceId);
      const loanObjectId = new Types.ObjectId(loanId);

      const loan = await LoanModel.findOne({
        _id: loanObjectId,
        workspaceId: workspaceObjectId,
        status: "active",
      }).session(session);

      if (!loan) {
        throw new LoanServiceError(
          "No se encontró el préstamo activo en este espacio de trabajo.",
          404,
        );
      }

      if (Object.keys(updates).length > 0) {
        loan.set(updates);
      }

      if (input.otherChargesMinor !== undefined) {
        const nextOtherChargesMinor = input.otherChargesMinor;
        const currentVersion = loan.currentScheduleVersion ?? 1;

        const schedules = await LoanScheduleModel.find({
          workspaceId: workspaceObjectId,
          loanId: loanObjectId,
          scheduleVersion: currentVersion,
          status: { $in: ["pending", "partial"] },
        })
          .sort({ installmentNumber: 1 })
          .session(session);

        for (const schedule of schedules) {
          const alreadyPaidMinor = schedule.otherChargesPaidMinor ?? 0;

          if (nextOtherChargesMinor < alreadyPaidMinor) {
            throw new LoanServiceError(
              `Los otros cargos de la cuota ${schedule.installmentNumber} no pueden ser inferiores al importe ya pagado (${alreadyPaidMinor}).`,
              409,
            );
          }
        }

        for (const schedule of schedules) {
          schedule.otherChargesMinor = nextOtherChargesMinor;
          await schedule.save({ session });
        }

        // Este campo requiere estar declarado también en loan.model.ts.
        loan.set("otherChargesMinor", nextOtherChargesMinor);

        await syncLoanBudgets({
          workspaceId: workspaceObjectId,
          loanType: loan.type,
          session,
        });
      }

      await loan.save({ session });
      updatedLoan = loan;
    });

    return updatedLoan;
  } finally {
    await session.endSession();
  }
}

export interface CancelLoanInput {
  workspaceId: string;
  userId: string;
  loanId: string;
}

/**
 * Cancela un préstamo recién desembolsado sin eliminar su historial contable.
 * Los movimientos originales permanecen intactos y se compensan con reversos.
 */
export async function cancelLoan(input: CancelLoanInput) {
  const { workspaceId, userId, loanId } = input;

  if (
    !isValidObjectId(workspaceId) ||
    !isValidObjectId(userId) ||
    !isValidObjectId(loanId)
  ) {
    throw new LoanServiceError(
      "Los identificadores del workspace, usuario o préstamo no son válidos.",
    );
  }

  await connectDB();

  const session = await mongoose.startSession();

  try {
    const result = await session.withTransaction(async () => {
      const workspaceObjectId = new Types.ObjectId(workspaceId);
      const userObjectId = new Types.ObjectId(userId);
      const loanObjectId = new Types.ObjectId(loanId);

      const loan = await LoanModel.findOne({
        _id: loanObjectId,
        workspaceId: workspaceObjectId,
        status: "active",
      }).session(session);

      if (!loan) {
        throw new LoanServiceError(
          "No se encontró un préstamo activo en este espacio de trabajo.",
          404,
        );
      }

      if (loan.origin !== "new_disbursement") {
        throw new LoanServiceError(
          "Solo se pueden cancelar préstamos cuyo origen sea un nuevo desembolso.",
          409,
        );
      }

      if (loan.outstandingPrincipalMinor !== loan.principalMinor) {
        throw new LoanServiceError(
          "El saldo pendiente no coincide con el capital inicial. No se puede cancelar con seguridad.",
          409,
        );
      }

      // Este bloqueo debe ser compartido por cancelaciones y pagos, incluso
      // cuando el pago solo contiene intereses o cargos.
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
        throw new LoanServiceError(
          "No se pudo bloquear la cuenta asociada al préstamo. Inténtalo nuevamente.",
          409,
        );
      }

      // La existencia de cualquier pago impide cancelar, incluso si solo
      // contiene intereses/cargos o un abono extraordinario.
      const existingPayment = await LoanPaymentModel.findOne({
        workspaceId: workspaceObjectId,
        loanId: loanObjectId,
      }).session(session);

      if (existingPayment) {
        throw new LoanServiceError(
          "No se puede cancelar un préstamo que ya tiene pagos registrados.",
          409,
        );
      }

      const settledSchedule = await LoanScheduleModel.findOne({
        workspaceId: workspaceObjectId,
        loanId: loanObjectId,
        status: { $in: ["partial", "paid"] },
      }).session(session);

      if (settledSchedule) {
        throw new LoanServiceError(
          "No se puede cancelar el préstamo porque existen cuotas parciales o pagadas.",
          409,
        );
      }

      const originalTransaction = await TransactionModel.findOne({
        workspaceId: workspaceObjectId,
        loanId: loanObjectId,
        type: "loan_disbursement",
        status: "confirmed",
        deletedAt: null,
      }).session(session);

      if (!originalTransaction) {
        throw new LoanServiceError(
          "No se encontró el desembolso original confirmado del préstamo.",
          409,
        );
      }

      const originalEntries = await LedgerEntryModel.find({
        workspaceId: workspaceObjectId,
        transactionId: originalTransaction._id,
        reversalOf: null,
      }).session(session);

      const expectedCashType =
        loan.type === "payable" ? "transfer_in" : "transfer_out";
      const expectedCashAmount =
        loan.type === "payable"
          ? loan.principalMinor
          : -loan.principalMinor;
      const expectedLoanAmount =
        loan.type === "payable"
          ? -loan.principalMinor
          : loan.principalMinor;

      const cashEntry = originalEntries.find(
        (entry: { accountId: Types.ObjectId; type: string; amountMinor: number }) =>
          entry.accountId.toString() === loan.disbursementAccountId?.toString() &&
          entry.type === expectedCashType &&
          entry.amountMinor === expectedCashAmount,
      );
      const loanEntry = originalEntries.find(
        (entry: { accountId: Types.ObjectId; type: string; amountMinor: number }) =>
          entry.accountId.toString() === loan.accountId.toString() &&
          entry.type === "loan_disbursement" &&
          entry.amountMinor === expectedLoanAmount,
      );

      if (
        originalEntries.length !== 2 ||
        !cashEntry ||
        !loanEntry ||
        originalEntries.some((entry: { currency: string }) => entry.currency !== loan.currency) ||
        originalTransaction.accountId.toString() !== loan.disbursementAccountId?.toString() ||
        originalTransaction.amountMinor !== loan.principalMinor ||
        originalTransaction.currency !== loan.currency
      ) {
        throw new LoanServiceError(
          "Los movimientos contables del desembolso no coinciden con los datos del préstamo. No se puede cancelar con seguridad.",
          409,
        );
      }

      const alreadyReversed = await LedgerEntryModel.findOne({
        workspaceId: workspaceObjectId,
        type: "reversal",
        reversalOf: { $in: originalEntries.map(
          (entry: { _id: Types.ObjectId }) => entry._id,
        ) },
      }).session(session);

      if (alreadyReversed) {
        throw new LoanServiceError(
          "El desembolso ya tiene movimientos de reversión registrados.",
          409,
        );
      }

      const reversalDate = new Date();
      const reversalEntries = originalEntries.map(
        (entry: {
          _id: Types.ObjectId;
          accountId: Types.ObjectId;
          amountMinor: number;
          currency: string;
        }) => ({
          workspaceId: workspaceObjectId,
          transactionId: originalTransaction._id,
          accountId: entry.accountId,
          type: "reversal" as const,
          amountMinor: -entry.amountMinor,
          currency: entry.currency,
          effectiveAt: reversalDate,
          reversalOf: entry._id,
          createdBy: userObjectId,
        }),
      );

      await LedgerEntryModel.create(reversalEntries, {
        session,
        ordered: true,
      });

      await LoanScheduleModel.updateMany(
        {
          workspaceId: workspaceObjectId,
          loanId: loanObjectId,
          status: "pending",
        },
        { $set: { status: "cancelled" } },
        { session },
      );

      loan.status = "cancelled";
      loan.outstandingPrincipalMinor = 0;
      await loan.save({ session });

      // Recalcular los presupuestos automáticos afectados por la cancelación.
      // Se mantiene dentro de la transacción para que la cancelación y la
      // sincronización de presupuestos sean atómicas.
      await syncLoanBudgets({
        workspaceId: workspaceObjectId,
        loanType: loan.type,
        session,
      });

      return { loan, reversals: reversalEntries };
    });

    if (!result) {
      throw new LoanServiceError("No se pudo cancelar el préstamo.", 500);
    }

    return result;
  } finally {
    await session.endSession();
  }
}

export async function createLoan(
  input: CreateLoanInput,
): Promise<CreateLoanResult> {
  const {
    workspaceId,
    userId,
    type,
    origin,
    name,
    counterparty,
    accountId,
    disbursementAccountId,
    principalMinor,
    otherChargesMinor = 0,
    currency,
    interestRate,
    amortizationMethod,
    paymentFrequency,
    installmentCount,
    firstPaymentDate,
    principalPaymentsMinor,
    startDate,
    dueDate,
    notes,
  } = input;

  // ------------------------------------------------------------
  // Validaciones iniciales
  // ------------------------------------------------------------

  if (
    !isValidObjectId(workspaceId) ||
    !isValidObjectId(userId) ||
    !isValidObjectId(accountId)
  ) {
    throw new LoanServiceError(
      "Los identificadores proporcionados no son válidos.",
    );
  }

  if (origin !== "new_disbursement" && origin !== "existing_balance") {
    throw new LoanServiceError("El origen del préstamo no es válido.");
  }

  if (type !== "payable" && type !== "receivable") {
    throw new LoanServiceError("El tipo de préstamo no es válido.");
  }

  if (typeof name !== "string" || name.trim().length < 2) {
    throw new LoanServiceError(
      "El nombre del préstamo debe tener al menos 2 caracteres.",
    );
  }

  if (typeof counterparty !== "string" || counterparty.trim().length < 1) {
    throw new LoanServiceError("Debes indicar la contraparte del préstamo.");
  }

  assertPositiveSafeInteger(principalMinor, "El capital");
  assertNonNegativeSafeInteger(otherChargesMinor, "Los otros cargos por cuota");

  if (!/^[A-Za-z]{3}$/.test(currency)) {
    throw new LoanServiceError("El código de moneda no es válido.");
  }

  if (
    typeof interestRate !== "string" ||
    !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(interestRate) ||
    !Number.isFinite(Number(interestRate)) ||
    Number(interestRate) >= 1000
  ) {
    throw new LoanServiceError("La tasa E.A. no es válida.");
  }

  assertValidDate(startDate, "La fecha de inicio");

  if (dueDate) {
    assertValidDate(dueDate, "La fecha de vencimiento");

    if (isBogotaCalendarDateBefore(dueDate, startDate)) {
      throw new LoanServiceError(
        "El vencimiento no puede ser anterior al día de inicio del préstamo.",
      );
    }
  }

  if (installmentCount !== undefined && installmentCount !== null) {
    assertPositiveSafeInteger(installmentCount, "El número de cuotas");
  }

  if (firstPaymentDate) {
    assertValidDate(firstPaymentDate, "La primera fecha de pago");

    if (isBogotaCalendarDateBefore(firstPaymentDate, startDate)) {
      throw new LoanServiceError(
        "La primera cuota no puede ser anterior al día de inicio del préstamo.",
      );
    }
  }

  if (installmentCount && !firstPaymentDate) {
    throw new LoanServiceError(
      "Debes indicar la fecha de la primera cuota para generar el cronograma.",
    );
  }

  if (!installmentCount && principalPaymentsMinor !== undefined) {
    throw new LoanServiceError(
      "No puedes indicar abonos por cuota sin definir el número de cuotas.",
    );
  }

  if (
    amortizationMethod !== "french" &&
    amortizationMethod !== "variable_principal"
  ) {
    throw new LoanServiceError("El método de amortización no es válido.");
  }

  if (origin === "new_disbursement") {
    if (!disbursementAccountId || !isValidObjectId(disbursementAccountId)) {
      throw new LoanServiceError(
        "Debes indicar una cuenta válida para recibir o entregar el desembolso.",
      );
    }

    if (disbursementAccountId === accountId) {
      throw new LoanServiceError(
        "La cuenta del préstamo y la cuenta del desembolso deben ser diferentes.",
      );
    }
  } else if (disbursementAccountId) {
    throw new LoanServiceError(
      "Un préstamo existente no debe generar un nuevo desembolso.",
    );
  }

  // ------------------------------------------------------------
  // Conexión y sesión
  // ------------------------------------------------------------

  await connectDB();

  const session = await mongoose.startSession();

  let result: {
    loan: unknown;
    schedules: unknown[];
    transaction: unknown | null;
  } | null = null;

  try {
    await session.withTransaction(async () => {
      const workspaceObjectId = new Types.ObjectId(workspaceId);
      const userObjectId = new Types.ObjectId(userId);
      const loanAccountObjectId = new Types.ObjectId(accountId);

      const normalizedCurrency = currency.toUpperCase();

      // --------------------------------------------------------
      // Validar cuenta asociada al préstamo
      // --------------------------------------------------------

      const expectedLoanAccountType =
        type === "payable" ? "loan_liability" : "loan_receivable";

      const loanAccount = await AccountModel.findOne({
        _id: loanAccountObjectId,
        workspaceId: workspaceObjectId,
        status: "active",
        type: expectedLoanAccountType,
        currency: normalizedCurrency,
        $or: [{ visibility: "shared" }, { createdBy: userObjectId }],
      }).session(session);

      if (!loanAccount) {
        throw new LoanServiceError(
          "La cuenta asociada no existe, no está activa, no es accesible o no coincide con el tipo y moneda del préstamo.",
        );
      }

      {
        // Serializa operaciones que modifican el capital asociado a esta cuenta.
        // El incremento no afecta el saldo calculado desde el ledger.
        const lockResult = await AccountModel.updateOne(
          {
            _id: loanAccountObjectId,
            workspaceId: workspaceObjectId,
            status: "active",
          },
          { $inc: { loanAssociationVersion: 1 } },
          { session },
        );

        if (lockResult.modifiedCount !== 1) {
          throw new LoanServiceError(
            "No se pudo bloquear la cuenta para actualizar el capital. Inténtalo nuevamente.",
            409,
          );
        }

        if (origin === "existing_balance") {
          const [ledgerSummary] = await LedgerEntryModel.aggregate<{
            balanceMinor: number;
            currencies: string[];
          }>([
            {
              $match: {
                workspaceId: workspaceObjectId,
                accountId: loanAccountObjectId,
              },
            },
            {
              $group: {
                _id: null,
                balanceMinor: { $sum: "$amountMinor" },
                currencies: { $addToSet: "$currency" },
              },
            },
          ]).session(session);

          const ledgerBalanceMinor = ledgerSummary?.balanceMinor ?? 0;

          if (
            ledgerSummary?.currencies.some(
              (ledgerCurrency) => ledgerCurrency !== normalizedCurrency,
            )
          ) {
            throw new LoanServiceError(
              "La cuenta contiene movimientos con monedas inconsistentes.",
              409,
            );
          }

          const [loanSummary] = await LoanModel.aggregate<{
            outstandingMinor: number;
          }>([
            {
              $match: {
                workspaceId: workspaceObjectId,
                accountId: loanAccountObjectId,
                currency: normalizedCurrency,
                status: "active",
              },
            },
            {
              $group: {
                _id: null,
                outstandingMinor: {
                  $sum: "$outstandingPrincipalMinor",
                },
              },
            },
          ]).session(session);

          assertExistingLoanBalanceMatches({
            type,
            ledgerBalanceMinor,
            associatedOutstandingMinor: loanSummary?.outstandingMinor ?? 0,
            newPrincipalMinor: principalMinor,
          });
        }
      }

      // --------------------------------------------------------
      // Validar cuenta del desembolso cuando corresponda
      // --------------------------------------------------------

      let disbursementAccount = null;

      if (origin === "new_disbursement") {
        disbursementAccount = await AccountModel.findOne({
          _id: new Types.ObjectId(disbursementAccountId!),
          workspaceId: workspaceObjectId,
          status: "active",
          type: { $in: CASH_ACCOUNT_TYPES },
          currency: normalizedCurrency,
          $or: [{ visibility: "shared" }, { createdBy: userObjectId }],
        }).session(session);

        if (!disbursementAccount) {
          throw new LoanServiceError(
            "La cuenta del desembolso no existe, no está activa o su moneda no coincide.",
          );
        }
      }

      // --------------------------------------------------------
      // Generar cronograma si se definió un plazo
      // --------------------------------------------------------

      const scheduleItems =
        installmentCount && firstPaymentDate
          ? generateSchedule({
              principalMinor,
              interestRate,
              installmentCount,
              paymentFrequency,
              firstPaymentDate,
              amortizationMethod,
              principalPaymentsMinor,
            })
          : [];

      if (
        dueDate &&
        scheduleItems.length > 0 &&
        isBogotaCalendarDateBefore(
          dueDate,
          scheduleItems[scheduleItems.length - 1].dueDate,
        )
      ) {
        throw new LoanServiceError(
          "La última cuota del cronograma supera la fecha de vencimiento.",
        );
      }

      // Garantizar la categoría reservada según el tipo de préstamo.
      // Se ejecuta dentro de la transacción para mantener la operación atómica.
      try {
        const ensureCategory =
          type === "payable"
            ? ensureFinancialObligationsCategory
            : ensureLoansReceivableCategory;

        await ensureCategory({
          workspaceId: workspaceObjectId,
          userId: userObjectId,
          session,
        });
      } catch (error) {
        if (error instanceof Error) {
          throw new LoanServiceError(error.message, 409);
        }

        throw error;
      }

      // --------------------------------------------------------
      // Crear préstamo
      // --------------------------------------------------------

      const loanDueDate =
        dueDate ??
        (scheduleItems.length > 0
          ? scheduleItems[scheduleItems.length - 1].dueDate
          : null);

      const [loan] = await LoanModel.create(
        [
          {
            workspaceId: workspaceObjectId,
            type,
            name: name.trim(),
            counterparty: counterparty.trim(),
            origin,
            accountId: loanAccountObjectId,
            disbursementAccountId: disbursementAccount?._id ?? null,
            principalMinor,
            outstandingPrincipalMinor: principalMinor,
            otherChargesMinor,
            currency: normalizedCurrency,
            interestRate,
            interestRateType: "effective_annual",
            amortizationMethod,
            paymentFrequency,
            installmentCount: installmentCount ?? null,
            currentScheduleVersion: 1,
            startDate,
            firstPaymentDate: firstPaymentDate ?? null,
            dueDate: loanDueDate,
            status: "active",
            notes: notes?.trim() || null,
            createdBy: userObjectId,
          },
        ],
        { session },
      );

      // --------------------------------------------------------
      // Crear cronograma
      // --------------------------------------------------------

      let schedules: unknown[] = [];

      if (scheduleItems.length > 0) {
        const scheduleDocuments = scheduleItems.map((item) => ({
          workspaceId: workspaceObjectId,
          loanId: loan._id,
          installmentNumber: item.installmentNumber,
          scheduleVersion: 1,
          dueDate: item.dueDate,
          principalMinor: item.principalMinor,
          interestMinor: item.interestMinor,
          otherChargesMinor,
          principalPaidMinor: 0,
          interestPaidMinor: 0,
          otherChargesPaidMinor: 0,
          balanceAfterMinor: item.balanceAfterMinor,
          status: "pending" as const,
          createdBy: userObjectId,
        }));

        schedules = await LoanScheduleModel.insertMany(scheduleDocuments, {
          session,
          ordered: true,
        });

        // Sincronizar el presupuesto automático con el cronograma recién creado.
        // Se ejecuta dentro de la misma transacción para mantener la atomicidad.
        await syncLoanBudgets({
          workspaceId: workspaceObjectId,
          loanType: type,
          session,
        });
      }

      // --------------------------------------------------------
      // Registrar desembolso únicamente para préstamos nuevos
      // --------------------------------------------------------

      let transaction = null;

      if (origin === "new_disbursement" && disbursementAccount) {
        const [createdTransaction] = await TransactionModel.create(
          [
            {
              workspaceId: workspaceObjectId,
              accountId: disbursementAccount._id,
              loanId: loan._id,
              type: "loan_disbursement",
              description: `Desembolso: ${name.trim()}`,
              date: startDate,
              amountMinor: principalMinor,
              currency: normalizedCurrency,
              status: "confirmed",
              createdBy: userObjectId,
              deletedAt: null,
              deletedBy: null,
            },
          ],
          { session },
        );

        // La cuenta de efectivo recibe el dinero si es deuda
        // y entrega el dinero si es un préstamo por cobrar.
        const cashMovementType =
          type === "payable" ? "transfer_in" : "transfer_out";

        const cashAmount =
          type === "payable" ? principalMinor : -principalMinor;

        await LedgerEntryModel.create(
          [
            {
              workspaceId: workspaceObjectId,
              transactionId: createdTransaction._id,
              accountId: disbursementAccount._id,
              type: cashMovementType,
              amountMinor: cashAmount,
              currency: normalizedCurrency,
              effectiveAt: startDate,
              reversalOf: null,
              createdBy: userObjectId,
            },
            {
              workspaceId: workspaceObjectId,
              transactionId: createdTransaction._id,
              accountId: loanAccount._id,
              type: "loan_disbursement",
              amountMinor:
                type === "payable" ? -principalMinor : principalMinor,
              currency: normalizedCurrency,
              effectiveAt: startDate,
              reversalOf: null,
              createdBy: userObjectId,
            },
          ],
          { session, ordered: true },
        );

        transaction = createdTransaction;
      }

      result = {
        loan,
        schedules,
        transaction,
      };
    });

    const completedResult = result as CreateLoanResult | null;

    if (!completedResult) {
      throw new LoanServiceError("No se pudo crear el préstamo.", 500);
    }

    return completedResult;
  } finally {
    await session.endSession();
  }
}
