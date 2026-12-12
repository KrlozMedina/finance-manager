import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/mongodb/connection", () => ({ connectDB: vi.fn() }));
vi.mock("@/modules/accounts/account.model", () => ({ AccountModel: {} }));
vi.mock("@/modules/transactions/transaction.model", () => ({
  TransactionModel: {},
}));
vi.mock("@/modules/transactions/ledger-entry.model", () => ({
  LedgerEntryModel: {},
}));
vi.mock("./loan.model", () => ({ LoanModel: {} }));
vi.mock("./loan-schedule.model", () => ({ default: {} }));
vi.mock("./loan-amortization.service", () => ({
  generateFrenchAmortizationSchedule: vi.fn(),
  generateVariablePrincipalSchedule: vi.fn(),
}));

import {
  assertExistingLoanBalanceMatches,
  LoanServiceError,
} from "./loan.service";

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
