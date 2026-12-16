import { beforeEach, describe, expect, it, vi } from "vitest";

import { BudgetModel } from "./budget.model";
import { CategoryModel } from "@/modules/categories/category.model";
import { WorkspaceModel } from "@/modules/workspaces/workspace.model";
import { LoanModel } from "@/modules/loans/loan.model";
import LoanScheduleModel from "@/modules/loans/loan-schedule.model";
import { syncLoanBudgets } from "./budget-loan-sync.service";

vi.mock("./budget.model", () => ({
  BudgetModel: {
    findOne: vi.fn(),
    updateOne: vi.fn(),
    find: vi.fn(),
  },
}));

vi.mock("@/modules/categories/category.model", () => ({
  CategoryModel: {
    findOne: vi.fn(),
  },
}));

vi.mock("@/modules/workspaces/workspace.model", () => ({
  WorkspaceModel: {
    findById: vi.fn(),
  },
}));

vi.mock("@/modules/loans/loan.model", () => ({
  LoanModel: {
    find: vi.fn(),
  },
}));

vi.mock("@/modules/loans/loan-schedule.model", () => ({
  default: {
    find: vi.fn(),
  },
}));

const session = {} as never;

const workspaceId = "65a000000000000000000001";
const categoryId = "65a000000000000000000002";
const userId = "65a000000000000000000003";
const loanId = "65a000000000000000000004";

function query<T>(value: T) {
  const result = {
    select: vi.fn(() => result),
    session: vi.fn(() => result),
    lean: vi.fn().mockResolvedValue(value),
  };
  return result;
}

function makeLoan(overrides: Record<string, unknown> = {}) {
  return {
    _id: { toString: () => loanId },
    currency: "COP",
    currentScheduleVersion: 1,
    createdBy: userId,
    ...overrides,
  };
}

function makeSchedule(overrides: Record<string, unknown> = {}) {
  return {
    loanId: { toString: () => loanId },
    scheduleVersion: 1,
    dueDate: new Date("2027-02-15T12:00:00.000Z"),
    principalMinor: 100_000,
    interestMinor: 10_000,
    otherChargesMinor: 5_000,
    ...overrides,
  };
}

describe("syncLoanBudgets", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(WorkspaceModel.findById).mockReturnValue(
      query({ settings: { timezone: "America/Bogota" } }) as never,
    );

    vi.mocked(CategoryModel.findOne).mockReturnValue(
      query({ _id: categoryId }) as never,
    );

    vi.mocked(LoanModel.find).mockReturnValue(
      query([makeLoan()]) as never,
    );

    vi.mocked(LoanScheduleModel.find).mockReturnValue(
      query([makeSchedule()]) as never,
    );

    vi.mocked(BudgetModel.findOne).mockReturnValue(
      query(null) as never,
    );

    vi.mocked(BudgetModel.updateOne).mockResolvedValue({
      acknowledged: true,
      matchedCount: 0,
      modifiedCount: 0,
      upsertedCount: 1,
      upsertedId: categoryId,
    } as never);

    vi.mocked(BudgetModel.find).mockReturnValue(
      query([]) as never,
    );
  });

  it("suma cuotas pending, partial y paid para conservar el importe original programado", async () => {
    const schedules = [
      makeSchedule({
        principalMinor: 100_000,
        interestMinor: 10_000,
        otherChargesMinor: 5_000,
      }),
      makeSchedule({
        principalMinor: 80_000,
        interestMinor: 8_000,
        otherChargesMinor: 2_000,
      }),
      makeSchedule({
        principalMinor: 50_000,
        interestMinor: 5_000,
        otherChargesMinor: 0,
      }),
    ];

    vi.mocked(LoanScheduleModel.find).mockReturnValue(
      query(schedules) as never,
    );

    await syncLoanBudgets({
      workspaceId,
      loanType: "payable",
      session,
    });

    expect(LoanScheduleModel.find).toHaveBeenCalledWith(
      expect.objectContaining({
        status: { $in: ["pending", "partial", "paid"] },
      }),
    );

    expect(BudgetModel.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: expect.anything(),
        categoryId,
        period: "2027-02",
        currency: "COP",
      }),
      expect.objectContaining({
        $set: expect.objectContaining({
          amountMinor: 260_000,
          source: "loan_schedule",
          status: "active",
        }),
      }),
      expect.objectContaining({
        upsert: true,
        session,
        runValidators: true,
      }),
    );
  });

  it("excluye cuotas de versiones antiguas del cronograma", async () => {
    vi.mocked(LoanScheduleModel.find).mockReturnValue(
      query([
        makeSchedule({
          scheduleVersion: 1,
          principalMinor: 100_000,
          interestMinor: 0,
          otherChargesMinor: 0,
        }),
        makeSchedule({
          scheduleVersion: 2,
          principalMinor: 200_000,
          interestMinor: 0,
          otherChargesMinor: 0,
        }),
      ]) as never,
    );

    await syncLoanBudgets({
      workspaceId,
      loanType: "payable",
      session,
    });

    expect(BudgetModel.updateOne).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        $set: expect.objectContaining({ amountMinor: 100_000 }),
      }),
      expect.anything(),
    );
  });

  it("separa los importes por periodo y moneda", async () => {
    vi.mocked(LoanModel.find).mockReturnValue(
      query([
        makeLoan({ currency: "COP" }),
        makeLoan({
          _id: { toString: () => "65a000000000000000000005" },
          currency: "USD",
        }),
      ]) as never,
    );

    vi.mocked(LoanScheduleModel.find).mockReturnValue(
      query([
        makeSchedule({
          principalMinor: 100_000,
          interestMinor: 0,
          otherChargesMinor: 0,
        }),
        makeSchedule({
          loanId: { toString: () => "65a000000000000000000005" },
          dueDate: new Date("2027-03-15T12:00:00.000Z"),
          principalMinor: 200_000,
          interestMinor: 0,
          otherChargesMinor: 0,
        }),
      ]) as never,
    );

    await syncLoanBudgets({
      workspaceId,
      loanType: "receivable",
      session,
    });

    expect(BudgetModel.updateOne).toHaveBeenCalledTimes(2);
    expect(BudgetModel.updateOne).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ period: "2027-02", currency: "COP" }),
      expect.objectContaining({
        $set: expect.objectContaining({ amountMinor: 100_000 }),
      }),
      expect.anything(),
    );
    expect(BudgetModel.updateOne).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ period: "2027-03", currency: "USD" }),
      expect.objectContaining({
        $set: expect.objectContaining({ amountMinor: 200_000 }),
      }),
      expect.anything(),
    );
  });

  it("no sobrescribe un presupuesto manual existente", async () => {
    vi.mocked(BudgetModel.findOne).mockReturnValue(
      query({ source: "manual" }) as never,
    );

    await expect(
      syncLoanBudgets({
        workspaceId,
        loanType: "payable",
        session,
      }),
    ).rejects.toThrow(/presupuesto manual/i);

    expect(BudgetModel.updateOne).not.toHaveBeenCalled();
  });

  it("conserva el presupuesto del periodo actual y solo busca archivar periodos futuros", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-13T16:00:00.000Z"));

    try {
      vi.mocked(LoanModel.find).mockReturnValue(query([]) as never);
      vi.mocked(BudgetModel.find).mockReturnValue(query([]) as never);

      await syncLoanBudgets({
        workspaceId,
        loanType: "payable",
        session,
      });

      expect(BudgetModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: expect.anything(),
          categoryId,
          source: "loan_schedule",
          status: "active",
          period: { $gt: "2026-12" },
        }),
      );

      // El presupuesto del mes actual no se incluye en el archivado.
      expect(BudgetModel.updateOne).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("archiva presupuestos automáticos futuros cuando ya no quedan préstamos activos", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-13T16:00:00.000Z"));

    try {
      const futureBudgetId = "65a000000000000000000099";

      vi.mocked(LoanModel.find).mockReturnValue(query([]) as never);
      vi.mocked(BudgetModel.find).mockReturnValue(
        query([
          {
            _id: futureBudgetId,
            period: "2027-01",
            currency: "COP",
          },
        ]) as never,
      );

      await syncLoanBudgets({
        workspaceId,
        loanType: "payable",
        session,
      });

      expect(BudgetModel.updateOne).toHaveBeenCalledWith(
        expect.objectContaining({
          _id: futureBudgetId,
          workspaceId: expect.anything(),
          source: "loan_schedule",
        }),
        { $set: { status: "archived" } },
        { session },
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("no consulta cronogramas cuando no existen préstamos activos", async () => {
    vi.mocked(LoanModel.find).mockReturnValue(query([]) as never);

    await syncLoanBudgets({
      workspaceId,
      loanType: "payable",
      session,
    });

    expect(LoanScheduleModel.find).not.toHaveBeenCalled();
    expect(BudgetModel.updateOne).not.toHaveBeenCalled();
  });
});
