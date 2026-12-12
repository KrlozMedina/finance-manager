import mongoose, { Types } from "mongoose";

import { connectDB } from "@/lib/mongodb/connection";

import { AccountModel } from "@/modules/accounts/account.model";
import { LoanModel } from "./loan.model";
import LoanScheduleModel from "./loan-schedule.model";

import { TransactionModel } from "@/modules/transactions/transaction.model";
import { LedgerEntryModel } from "@/modules/transactions/ledger-entry.model";

import {
  generateFrenchAmortizationSchedule,
  generateVariablePrincipalSchedule,
} from "./loan-amortization.service";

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

function assertPositiveSafeInteger(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new LoanServiceError(
      `${field} debe ser un entero seguro mayor que cero.`,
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

    if (dueDate < startDate) {
      throw new LoanServiceError(
        "El vencimiento no puede ser anterior al inicio del préstamo.",
      );
    }
  }

  if (installmentCount !== undefined && installmentCount !== null) {
    assertPositiveSafeInteger(installmentCount, "El número de cuotas");
  }

  if (firstPaymentDate) {
    assertValidDate(firstPaymentDate, "La primera fecha de pago");

    if (firstPaymentDate < startDate) {
      throw new LoanServiceError(
        "La primera cuota no puede ser anterior al inicio del préstamo.",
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
        scheduleItems[scheduleItems.length - 1].dueDate > dueDate
      ) {
        throw new LoanServiceError(
          "La última cuota del cronograma supera la fecha de vencimiento.",
        );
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
          otherChargesMinor: item.otherChargesMinor,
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
