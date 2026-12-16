import mongoose from "mongoose";
import { describe, expect, it, vi, afterEach } from "vitest";

vi.mock("@/lib/mongodb/connection", () => ({ connectDB: vi.fn() }));
vi.mock("@/modules/accounts/account.model", () => ({ AccountModel: { updateOne: vi.fn() } }));
vi.mock("@/modules/transactions/transaction.model", () => ({
  TransactionModel: { findOne: vi.fn() },
}));
vi.mock("@/modules/transactions/ledger-entry.model", () => ({
  LedgerEntryModel: { find: vi.fn(), findOne: vi.fn(), create: vi.fn() },
}));
vi.mock("./loan.model", () => ({
  LoanModel: {
    findOneAndUpdate: vi.fn(),
    findOne: vi.fn(),
  },
}));
vi.mock("./loan-schedule.model", () => ({ default: { findOne: vi.fn(), updateMany: vi.fn() } }));
vi.mock("./loan-payment.model", () => ({ default: { findOne: vi.fn() } }));
vi.mock("./loan-amortization.service", () => ({
  generateFrenchAmortizationSchedule: vi.fn(),
  generateVariablePrincipalSchedule: vi.fn(),
}));
vi.mock("@/modules/budgets/budget-loan-sync.service", () => ({
  syncLoanBudgets: vi.fn().mockResolvedValue(undefined),
}));

import {
  assertExistingLoanBalanceMatches,
  cancelLoan,
  LoanServiceError,
  updateLoan,
} from "./loan.service";
import { LoanModel } from "./loan.model";
import { AccountModel } from "@/modules/accounts/account.model";
import { TransactionModel } from "@/modules/transactions/transaction.model";
import { LedgerEntryModel } from "@/modules/transactions/ledger-entry.model";
import LoanScheduleModel from "./loan-schedule.model";
import LoanPaymentModel from "./loan-payment.model";
import { syncLoanBudgets } from "@/modules/budgets/budget-loan-sync.service";

describe("assertExistingLoanBalanceMatches", () => {
  it("acepta una deuda cuando el saldo negativo coincide con el capital total", () => {
    expect(() =>
      assertExistingLoanBalanceMatches({
        type: "payable",
        ledgerBalanceMinor: -15_000_000,
        associatedOutstandingMinor: 10_000_000,
        newPrincipalMinor: 5_000_000,
      }),
    ).not.toThrow();
  });

  it("acepta una cuenta por cobrar cuando el saldo positivo coincide", () => {
    expect(() =>
      assertExistingLoanBalanceMatches({
        type: "receivable",
        ledgerBalanceMinor: 15_000_000,
        associatedOutstandingMinor: 10_000_000,
        newPrincipalMinor: 5_000_000,
      }),
    ).not.toThrow();
  });

  it("rechaza una diferencia con HTTP 409", () => {
    try {
      assertExistingLoanBalanceMatches({
        type: "payable",
        ledgerBalanceMinor: -10_000_000,
        associatedOutstandingMinor: 0,
        newPrincipalMinor: 15_000_000,
      });
      throw new Error("Se esperaba que la validación fallara.");
    } catch (error) {
      expect(error).toBeInstanceOf(LoanServiceError);
      expect((error as LoanServiceError).statusCode).toBe(409);
      expect((error as Error).message).toContain("no coincide exactamente");
    }
  });

  it("rechaza importes que no sean enteros seguros", () => {
    expect(() =>
      assertExistingLoanBalanceMatches({
        type: "receivable",
        ledgerBalanceMinor: Number.MAX_SAFE_INTEGER + 1,
        associatedOutstandingMinor: 0,
        newPrincipalMinor: 1,
      }),
    ).toThrow("No se pudo validar el saldo contable");
  });

  it("rechaza la suma de capital que desborda el entero seguro", () => {
    expect(() =>
      assertExistingLoanBalanceMatches({
        type: "receivable",
        ledgerBalanceMinor: 0,
        associatedOutstandingMinor: Number.MAX_SAFE_INTEGER,
        newPrincipalMinor: 1,
      }),
    ).toThrow("supera el límite de enteros seguros");
  });
});

describe("updateLoan", () => {
  const validIds = {
    workspaceId: "507f1f77bcf86cd799439011",
    loanId: "507f1f77bcf86cd799439012",
  };

  const setupUpdateLoan = (loan: Record<string, unknown> | null) => {
    const session = {
      withTransaction: vi.fn(async (callback: () => Promise<unknown>) =>
        callback(),
      ),
      endSession: vi.fn().mockResolvedValue(undefined),
    };

    const loanDocument = loan
      ? {
          ...loan,
          set: vi.fn(function (this: Record<string, unknown>, updates) {
            Object.assign(this, updates);
          }),
          save: vi.fn().mockResolvedValue(undefined),
        }
      : null;

    vi.spyOn(mongoose, "startSession").mockResolvedValue(session as never);

    vi.mocked(LoanModel.findOne).mockReturnValue(
      sessionQuery(loanDocument) as never,
    );

    return { session, loanDocument };
  };

  it("actualiza únicamente los campos descriptivos permitidos", async () => {
    const { loanDocument, session } = setupUpdateLoan({
      _id: validIds.loanId,
      name: "Crédito original",
    });

    await updateLoan({
      ...validIds,
      name: "  Crédito actualizado  ",
      counterparty: "  Banco Ejemplo  ",
      notes: "  Nota  ",
    });

    expect(LoanModel.findOne).toHaveBeenCalledWith({
      _id: expect.anything(),
      workspaceId: expect.anything(),
      status: "active",
    });

    expect(loanDocument!.set).toHaveBeenCalledWith({
      name: "Crédito actualizado",
      counterparty: "Banco Ejemplo",
      notes: "Nota",
    });

    expect(loanDocument!.save).toHaveBeenCalledWith({ session });
    expect(session.endSession).toHaveBeenCalled();
  });

  it("permite limpiar las notas", async () => {
    const { loanDocument } = setupUpdateLoan({
      _id: validIds.loanId,
    });

    await updateLoan({ ...validIds, notes: "   " });

    expect(loanDocument!.set).toHaveBeenCalledWith({
      notes: null,
    });
  });

  it("rechaza una solicitud sin campos editables", async () => {
    await expect(updateLoan(validIds)).rejects.toThrow("al menos un campo");
  });

  it("rechaza un nombre fuera de los límites del modelo", async () => {
    await expect(
      updateLoan({ ...validIds, name: "A" }),
    ).rejects.toThrow("entre 2 y 120");
  });

  it("rechaza notas que superan el máximo permitido", async () => {
    await expect(
      updateLoan({ ...validIds, notes: "x".repeat(1001) }),
    ).rejects.toThrow("1000 caracteres");
  });

  it("devuelve 404 si no existe un préstamo activo en el workspace", async () => {
    setupUpdateLoan(null);

    await expect(
      updateLoan({ ...validIds, name: "Nombre válido" }),
    ).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

const validCancelIds = {
  workspaceId: "507f1f77bcf86cd799439011",
  userId: "507f1f77bcf86cd799439012",
  loanId: "507f1f77bcf86cd799439013",
};

function sessionQuery<T>(value: T) {
  return { session: vi.fn().mockResolvedValue(value) };
}

describe("cancelLoan", () => {
  const originalLoanEntry = {
    _id: { toString: () => "507f1f77bcf86cd799439021" },
    accountId: { toString: () => "507f1f77bcf86cd799439031" },
    type: "loan_disbursement",
    amountMinor: -100_000,
    currency: "COP",
  };
  const originalCashEntry = {
    _id: { toString: () => "507f1f77bcf86cd799439022" },
    accountId: { toString: () => "507f1f77bcf86cd799439032" },
    type: "transfer_in",
    amountMinor: 100_000,
    currency: "COP",
  };

  const setupSuccessfulCancellation = () => {
    const loan = {
      origin: "new_disbursement",
      type: "payable",
      accountId: { toString: () => "507f1f77bcf86cd799439031" },
      disbursementAccountId: { toString: () => "507f1f77bcf86cd799439032" },
      principalMinor: 100_000,
      outstandingPrincipalMinor: 100_000,
      currency: "COP",
      status: "active",
      save: vi.fn().mockResolvedValue(undefined),
    };
    const originalTransaction = {
      _id: "507f1f77bcf86cd799439041",
      accountId: { toString: () => "507f1f77bcf86cd799439032" },
      amountMinor: 100_000,
      currency: "COP",
    };
    const session = {
      withTransaction: vi.fn(async (callback: () => Promise<unknown>) => callback()),
      endSession: vi.fn().mockResolvedValue(undefined),
    };

    vi.spyOn(mongoose, "startSession").mockResolvedValue(session as never);
    vi.mocked(LoanModel.findOne).mockReturnValue(sessionQuery(loan) as never);
    vi.mocked(AccountModel.updateOne).mockResolvedValue({ modifiedCount: 1 } as never);
    vi.mocked(LoanPaymentModel.findOne).mockReturnValue(sessionQuery(null) as never);
    vi.mocked(LoanScheduleModel.findOne).mockReturnValue(sessionQuery(null) as never);
    vi.mocked(TransactionModel.findOne).mockReturnValue(sessionQuery(originalTransaction) as never);
    vi.mocked(LedgerEntryModel.find).mockReturnValue(
      sessionQuery([originalCashEntry, originalLoanEntry]) as never,
    );
    vi.mocked(LedgerEntryModel.findOne).mockReturnValue(sessionQuery(null) as never);
    vi.mocked(LedgerEntryModel.create).mockResolvedValue([] as never);
    vi.mocked(LoanScheduleModel.updateMany).mockResolvedValue({ modifiedCount: 2 } as never);
    vi.mocked(syncLoanBudgets).mockResolvedValue(undefined);

    return { loan, session };
  };

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("revierte los dos movimientos y cancela préstamo y cuotas pendientes", async () => {
    const { loan, session } = setupSuccessfulCancellation();

    const result = await cancelLoan(validCancelIds);

    expect(LedgerEntryModel.create).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ type: "reversal", amountMinor: -100_000 }),
        expect.objectContaining({ type: "reversal", amountMinor: 100_000 }),
      ]),
      expect.objectContaining({ ordered: true, session: expect.anything() }),
    );
    expect(LoanScheduleModel.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ status: "pending" }),
      { $set: { status: "cancelled" } },
      expect.objectContaining({ session: expect.anything() }),
    );
    expect(loan.status).toBe("cancelled");
    expect(loan.outstandingPrincipalMinor).toBe(0);
    expect(loan.save).toHaveBeenCalled();
    expect(syncLoanBudgets).toHaveBeenCalledWith({
      workspaceId: expect.anything(),
      loanType: "payable",
      session,
    });
    expect(result.loan).toBe(loan);
    expect(result.reversals).toHaveLength(2);
  });

  it("rechaza préstamos que no provienen de un nuevo desembolso", async () => {
    const session = {
      withTransaction: vi.fn(async (callback: () => Promise<unknown>) => callback()),
      endSession: vi.fn().mockResolvedValue(undefined),
    };
    vi.spyOn(mongoose, "startSession").mockResolvedValue(session as never);
    vi.mocked(LoanModel.findOne).mockReturnValue(
      sessionQuery({ origin: "existing_balance" }) as never,
    );

    await expect(cancelLoan(validCancelIds)).rejects.toMatchObject({ statusCode: 409 });
    expect(AccountModel.updateOne).not.toHaveBeenCalled();
  });

  it("rechaza la cancelación cuando existe cualquier pago registrado", async () => {
    const { loan } = setupSuccessfulCancellation();
    vi.mocked(LoanPaymentModel.findOne).mockReturnValue(sessionQuery({ _id: "payment" }) as never);

    await expect(cancelLoan(validCancelIds)).rejects.toMatchObject({ statusCode: 409 });
    expect(loan.save).not.toHaveBeenCalled();
    expect(LedgerEntryModel.create).not.toHaveBeenCalled();
  });

  it("rechaza cuotas parciales o pagadas aunque no exista LoanPayment", async () => {
    setupSuccessfulCancellation();
    vi.mocked(LoanScheduleModel.findOne).mockReturnValue(
      sessionQuery({ status: "partial" }) as never,
    );

    await expect(cancelLoan(validCancelIds)).rejects.toMatchObject({ statusCode: 409 });
    expect(LedgerEntryModel.create).not.toHaveBeenCalled();
  });

  it("rechaza movimientos originales incompletos o inconsistentes", async () => {
    setupSuccessfulCancellation();
    vi.mocked(LedgerEntryModel.find).mockReturnValue(sessionQuery([originalLoanEntry]) as never);

    await expect(cancelLoan(validCancelIds)).rejects.toMatchObject({ statusCode: 409 });
    expect(LedgerEntryModel.create).not.toHaveBeenCalled();
  });

  it("rechaza identificadores inválidos antes de conectar a la base de datos", async () => {
    await expect(cancelLoan({ ...validCancelIds, loanId: "invalid" })).rejects.toThrow(
      "identificadores",
    );
  });
});
