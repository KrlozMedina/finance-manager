import mongoose from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

const budgetMocks = vi.hoisted(() => ({
  connectDB: vi.fn(),
  budgetFind: vi.fn(),
  categoryFind: vi.fn(),
  transactionAggregate: vi.fn(),
}));

vi.mock("@/lib/mongodb/connection", () => ({
  connectDB: budgetMocks.connectDB,
}));

vi.mock("./budget.model", () => ({
  BudgetModel: {
    find: budgetMocks.budgetFind,
  },
}));

vi.mock("@/modules/categories/category.model", () => ({
  CategoryModel: {
    find: budgetMocks.categoryFind,
  },
}));

vi.mock("@/modules/transactions/transaction.model", () => ({
  TransactionModel: {
    aggregate: budgetMocks.transactionAggregate,
  },
}));

import { getBudgetExecutions } from "./budget.service";

const workspaceId = new mongoose.Types.ObjectId().toString();
const budgetId = new mongoose.Types.ObjectId();
const categoryId = new mongoose.Types.ObjectId();
const childCategoryId = new mongoose.Types.ObjectId();

const budget = {
  _id: budgetId,
  workspaceId: new mongoose.Types.ObjectId(workspaceId),
  categoryId: {
    _id: categoryId,
    name: "Obligaciones financieras",
    icon: "landmark",
    color: "#64748b",
    parentId: null,
    type: "expense",
  },
  period: "2026-01",
  amountMinor: 500_000,
  currency: "COP",
  timezone: "America/Bogota",
  status: "active",
};

function configureQueries() {
  budgetMocks.budgetFind.mockReturnValue({
    populate: vi.fn().mockReturnThis(),
    sort: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue([budget]),
  });

  budgetMocks.categoryFind.mockReturnValue({
    select: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue([
      { _id: categoryId, parentId: null, type: "expense" },
      {
        _id: childCategoryId,
        parentId: categoryId,
        type: "expense",
      },
    ]),
  });

  budgetMocks.transactionAggregate.mockResolvedValue([]);
}

function getEntriesProjection() {
  const pipeline = budgetMocks.transactionAggregate.mock.calls[0][0];
  const projectStage = pipeline.find(
    (stage: Record<string, unknown>) => "$project" in stage
  ) as {
    $project: {
      entries: {
        $concatArrays: unknown[];
      };
    };
  };

  return projectStage.$project.entries.$concatArrays;
}

describe("getBudgetExecutions - pagos de préstamos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    configureQueries();
  });

  it("incluye loan_repayment en gastos y utiliza el importe completo de la transacción", async () => {
    await getBudgetExecutions(workspaceId, "2026-01");

    const entriesProjection = getEntriesProjection();
    const expenseBlock = entriesProjection[0] as Record<string, unknown>;
    const expenseCondition = JSON.stringify(expenseBlock);

    expect(expenseCondition).toContain('"loan_repayment"');
    expect(expenseCondition).toContain('"$categoryId"');
    expect(expenseCondition).toContain('"$amountMinor"');
  });

  it("no agrega accountingEntries de loan_repayment como un bloque adicional de gastos", async () => {
    await getBudgetExecutions(workspaceId, "2026-01");

    const entriesProjection = getEntriesProjection();
    const accountingBlock = entriesProjection[3] as Record<string, unknown>;
    const accountingCondition = JSON.stringify(accountingBlock);

    expect(accountingCondition).toContain('"debt_payment"');
    expect(accountingCondition).not.toContain('"loan_repayment"');
    expect(accountingCondition).toContain('"$$entry.type"');
    expect(accountingCondition).toContain('"income"');
  });

  it("conserva accountingEntries de tipo income para debt_payment", async () => {
    await getBudgetExecutions(workspaceId, "2026-01");

    const entriesProjection = getEntriesProjection();
    const debtPaymentBlock = entriesProjection[3] as Record<string, unknown>;
    const debtPaymentCondition = JSON.stringify(debtPaymentBlock);

    expect(debtPaymentCondition).toContain('"debt_payment"');
    expect(debtPaymentCondition).toContain('"$$entry.categoryId"');
    expect(debtPaymentCondition).toContain('"$$entry.amountMinor"');
    expect(debtPaymentCondition).toContain('"income"');
  });

  it("calcula la ejecución usando únicamente importes de la moneda y periodo del presupuesto", async () => {
    budgetMocks.transactionAggregate.mockResolvedValue([
      {
        _id: {
          categoryId,
          currency: "COP",
          date: new Date("2026-01-15T15:00:00.000Z"),
        },
        executedMinor: 125_000,
      },
      {
        _id: {
          categoryId,
          currency: "USD",
          date: new Date("2026-01-15T15:00:00.000Z"),
        },
        executedMinor: 90_000,
      },
      {
        _id: {
          categoryId,
          currency: "COP",
          date: new Date("2026-02-01T05:00:00.000Z"),
        },
        executedMinor: 70_000,
      },
      {
        _id: {
          categoryId: childCategoryId,
          currency: "COP",
          date: new Date("2026-01-20T15:00:00.000Z"),
        },
        executedMinor: 25_000,
      },
    ]);

    const [execution] = await getBudgetExecutions(
      workspaceId,
      "2026-01"
    );

    expect(execution.executedMinor).toBe(150_000);
    expect(execution.remainingMinor).toBe(350_000);
    expect(execution.percentage).toBe(30);
  });
});
