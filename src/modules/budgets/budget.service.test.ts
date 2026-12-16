import mongoose from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connectDB: vi.fn(),
  budgetFind: vi.fn(),
  budgetFindOne: vi.fn(),
  budgetFindOneAndUpdate: vi.fn(),
  budgetCreate: vi.fn(),
  categoryFind: vi.fn(),
  categoryFindOne: vi.fn(),
  workspaceFindById: vi.fn(),
  transactionAggregate: vi.fn(),
  loanFind: vi.fn(),
  scheduleFind: vi.fn(),
}));

vi.mock("@/lib/mongodb/connection", () => ({ connectDB: mocks.connectDB }));
vi.mock("./budget.model", () => ({ BudgetModel: {
  find: mocks.budgetFind,
  findOne: mocks.budgetFindOne,
  findOneAndUpdate: mocks.budgetFindOneAndUpdate,
  create: mocks.budgetCreate,
} }));
vi.mock("@/modules/categories/category.model", () => ({ CategoryModel: {
  find: mocks.categoryFind,
  findOne: mocks.categoryFindOne,
} }));
vi.mock("@/modules/workspaces/workspace.model", () => ({ WorkspaceModel: { findById: mocks.workspaceFindById } }));
vi.mock("@/modules/transactions/transaction.model", () => ({ TransactionModel: { aggregate: mocks.transactionAggregate } }));
vi.mock("@/modules/loans/loan.model", () => ({ LoanModel: { find: mocks.loanFind } }));
vi.mock("@/modules/loans/loan-schedule.model", () => ({ default: { find: mocks.scheduleFind } }));

import { createBudget, getBudgetExecutions, updateBudget } from "./budget.service";

const workspaceId = new mongoose.Types.ObjectId().toString();
const userId = new mongoose.Types.ObjectId().toString();
const budgetId = new mongoose.Types.ObjectId();
const categoryId = new mongoose.Types.ObjectId();
const childCategoryId = new mongoose.Types.ObjectId();
const createInput = { workspaceId, userId, categoryId: categoryId.toString(), period: "2026-01", amountMinor: 250_000, currency: "cop" };
const budget = {
  _id: budgetId,
  workspaceId: new mongoose.Types.ObjectId(workspaceId),
  categoryId: { _id: categoryId, key: "financial_obligations", name: "Obligaciones financieras", icon: "landmark", color: "#64748b", parentId: null, type: "expense" },
  period: "2026-01", amountMinor: 500_000, currency: "COP", timezone: "America/Bogota", status: "active",
};

function mockWorkspace(value: { settings?: { timezone?: string } } | null = { settings: { timezone: "America/Bogota" } }) {
  mocks.workspaceFindById.mockReturnValue({ select: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue(value) });
}
function mockCategory(value: Record<string, unknown> | null = { _id: categoryId, key: "food", type: "expense", status: "active" }) {
  mocks.categoryFindOne.mockReturnValue({ lean: vi.fn().mockResolvedValue(value) });
}
function mockExistingBudget(value: Record<string, unknown> | null = { _id: budgetId, workspaceId, source: "manual", status: "active" }) {
  mocks.budgetFindOne.mockReturnValue({ lean: vi.fn().mockResolvedValue(value) });
}
function configureExecutionQueries() {
  mocks.budgetFind.mockReturnValue({ populate: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([budget]) });
  mocks.categoryFind.mockReturnValue({ select: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([
    { _id: categoryId, parentId: null, type: "expense" },
    { _id: childCategoryId, parentId: categoryId, type: "expense" },
  ]) });
  mocks.transactionAggregate.mockResolvedValue([]);
  mocks.loanFind.mockReturnValue({ select: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([]) });
  mocks.scheduleFind.mockReturnValue({ select: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([]) });
}
function getEntriesProjection() {
  const pipeline = mocks.transactionAggregate.mock.calls[0][0];
  const project = pipeline.find((stage: Record<string, unknown>) => "$project" in stage) as { $project: { entries: { $concatArrays: unknown[] } } };
  return project.$project.entries.$concatArrays;
}

describe("createBudget", () => {
  beforeEach(() => {
    vi.clearAllMocks(); mockWorkspace(); mockCategory();
    mocks.budgetCreate.mockResolvedValue({ _id: budgetId, currency: "COP" });
  });
  it("crea presupuesto manual normalizando moneda y usando timezone del workspace", async () => {
    const result = await createBudget(createInput);
    expect(mocks.budgetCreate).toHaveBeenCalledWith({
      workspaceId, categoryId: createInput.categoryId, period: "2026-01", amountMinor: 250_000,
      currency: "COP", timezone: "America/Bogota", status: "active", createdBy: userId,
    });
    expect(result.currency).toBe("COP");
  });
  it.each(["financial_obligations", "loans_receivable"])("rechaza categoría reservada %s", async (key) => {
    mockCategory({ _id: categoryId, key, type: "expense", status: "active" });
    await expect(createBudget(createInput)).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.budgetCreate).not.toHaveBeenCalled();
  });
  it("rechaza categoría inexistente, inactiva o de otro workspace", async () => {
    mockCategory(null);
    await expect(createBudget(createInput)).rejects.toMatchObject({ statusCode: 404 });
  });
  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])("rechaza importe inválido %s", async (amountMinor) => {
    await expect(createBudget({ ...createInput, amountMinor })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.connectDB).not.toHaveBeenCalled();
  });
  it("rechaza moneda inválida", async () => {
    await expect(createBudget({ ...createInput, currency: "US" })).rejects.toMatchObject({ statusCode: 400 });
  });
  it("rechaza periodo inválido", async () => {
    await expect(createBudget({ ...createInput, period: "2026-13" })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.budgetCreate).not.toHaveBeenCalled();
  });
  it("devuelve 404 si el workspace no existe", async () => {
    mockWorkspace(null);
    await expect(createBudget(createInput)).rejects.toMatchObject({ statusCode: 404 });
  });
  it("devuelve 409 si el workspace no tiene timezone", async () => {
    mockWorkspace({ settings: {} });
    await expect(createBudget(createInput)).rejects.toMatchObject({ statusCode: 409 });
  });
  it("convierte duplicate key en conflicto controlado", async () => {
    mocks.budgetCreate.mockRejectedValue({ code: 11000 });
    await expect(createBudget(createInput)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("updateBudget", () => {
  beforeEach(() => {
    vi.clearAllMocks(); mockExistingBudget();
    mocks.budgetFindOneAndUpdate.mockResolvedValue({ _id: budgetId, amountMinor: 300_000, status: "active" });
  });
  it("actualiza el límite de un presupuesto manual", async () => {
    await updateBudget({ workspaceId, budgetId: budgetId.toString(), amountMinor: 300_000 });
    expect(mocks.budgetFindOneAndUpdate).toHaveBeenCalledWith(
      { _id: budgetId.toString(), workspaceId, source: { $ne: "loan_schedule" } },
      { $set: { amountMinor: 300_000 } }, { new: true, runValidators: true },
    );
  });
  it("reactiva un presupuesto manual archivado", async () => {
    mockExistingBudget({ _id: budgetId, workspaceId, source: "manual", status: "archived" });
    await updateBudget({ workspaceId, budgetId: budgetId.toString(), status: "active" });
    expect(mocks.budgetFindOneAndUpdate).toHaveBeenCalledWith(expect.any(Object), { $set: { status: "active" } }, expect.any(Object));
  });
  it("trata documentos antiguos sin source como manuales", async () => {
    mockExistingBudget({ _id: budgetId, workspaceId, status: "active" });
    await updateBudget({ workspaceId, budgetId: budgetId.toString(), amountMinor: 275_000 });
    expect(mocks.budgetFindOneAndUpdate).toHaveBeenCalledOnce();
  });
  it("impide modificar o archivar presupuestos automáticos", async () => {
    mockExistingBudget({ _id: budgetId, workspaceId, source: "loan_schedule", status: "active" });
    await expect(updateBudget({ workspaceId, budgetId: budgetId.toString(), status: "archived" })).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.budgetFindOneAndUpdate).not.toHaveBeenCalled();
  });
  it("rechaza presupuesto que no pertenece al workspace", async () => {
    mockExistingBudget(null);
    await expect(updateBudget({ workspaceId, budgetId: budgetId.toString(), amountMinor: 300_000 })).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.budgetFindOneAndUpdate).not.toHaveBeenCalled();
  });
  it("rechaza actualizaciones vacías", async () => {
    await expect(updateBudget({ workspaceId, budgetId: budgetId.toString() })).rejects.toMatchObject({ statusCode: 400 });
  });
  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])("rechaza límite inválido %s", async (amountMinor) => {
    await expect(updateBudget({ workspaceId, budgetId: budgetId.toString(), amountMinor })).rejects.toMatchObject({ statusCode: 400 });
  });
  it("rechaza estados no permitidos", async () => {
    await expect(updateBudget({ workspaceId, budgetId: budgetId.toString(), status: "pending" as never })).rejects.toMatchObject({ statusCode: 400 });
  });
  it("devuelve conflicto si el presupuesto cambia a automático durante la actualización", async () => {
    mocks.budgetFindOneAndUpdate.mockResolvedValue(null);
    await expect(updateBudget({ workspaceId, budgetId: budgetId.toString(), amountMinor: 300_000 })).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("getBudgetExecutions - pagos de préstamos", () => {
  beforeEach(() => { vi.clearAllMocks(); configureExecutionQueries(); });
  it("incluye loan_repayment en gastos usando importe completo", async () => {
    await getBudgetExecutions(workspaceId, "2026-01");
    const condition = JSON.stringify(getEntriesProjection()[0]);
    expect(condition).toContain('"loan_repayment"');
    expect(condition).toContain('"$categoryId"');
    expect(condition).toContain('"$amountMinor"');
  });
  it("incluye debt_payment en ingresos usando importe completo", async () => {
    await getBudgetExecutions(workspaceId, "2026-01");
    const condition = JSON.stringify(getEntriesProjection()[1]);
    expect(condition).toContain('"debt_payment"');
    expect(condition).toContain('"$categoryId"');
    expect(condition).toContain('"$amountMinor"');
  });
  it("no duplica importes mediante accountingEntries", async () => {
    await getBudgetExecutions(workspaceId, "2026-01");
    const condition = JSON.stringify(getEntriesProjection());
    expect(condition).not.toContain('"$accountingEntries"');
    expect(condition).not.toContain('"$$entry.categoryId"');
    expect(condition).not.toContain('"$$entry.amountMinor"');
  });
  it("filtra por moneda, periodo y categoría raíz o subcategoría", async () => {
    mocks.transactionAggregate.mockResolvedValue([
      { _id: { categoryId, currency: "COP", date: new Date("2026-01-15T15:00:00.000Z") }, executedMinor: 125_000 },
      { _id: { categoryId, currency: "USD", date: new Date("2026-01-15T15:00:00.000Z") }, executedMinor: 90_000 },
      { _id: { categoryId, currency: "COP", date: new Date("2026-02-01T05:00:00.000Z") }, executedMinor: 70_000 },
      { _id: { categoryId: childCategoryId, currency: "COP", date: new Date("2026-01-20T15:00:00.000Z") }, executedMinor: 25_000 },
    ]);
    const [execution] = await getBudgetExecutions(workspaceId, "2026-01");
    expect(execution.executedMinor).toBe(150_000);
    expect(execution.scheduledMinor).toBe(0);
    expect(execution.remainingMinor).toBe(350_000);
    expect(execution.percentage).toBe(30);
  });
  it("incluye solo saldo pendiente de cuotas de la versión vigente", async () => {
    const loanId = new mongoose.Types.ObjectId();
    mocks.loanFind.mockReturnValue({ select: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([{ _id: loanId, currency: "COP", currentScheduleVersion: 2 }]) });
    mocks.scheduleFind.mockReturnValue({ select: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([
      { loanId, scheduleVersion: 2, dueDate: new Date("2026-01-20T15:00:00.000Z"), principalMinor: 200_000, interestMinor: 30_000, otherChargesMinor: 20_000, principalPaidMinor: 50_000, interestPaidMinor: 10_000, otherChargesPaidMinor: 0 },
      { loanId, scheduleVersion: 1, dueDate: new Date("2026-01-22T15:00:00.000Z"), principalMinor: 900_000, interestMinor: 50_000, otherChargesMinor: 0, principalPaidMinor: 0, interestPaidMinor: 0, otherChargesPaidMinor: 0 },
    ]) });
    const [execution] = await getBudgetExecutions(workspaceId, "2026-01");
    expect(execution.executedMinor).toBe(0);
    expect(execution.scheduledMinor).toBe(190_000);
    expect(execution.remainingMinor).toBe(310_000);
    expect(execution.percentage).toBe(0);
  });
});
