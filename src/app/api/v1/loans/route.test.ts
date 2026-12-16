import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getActiveWorkspace: vi.fn(),
  requireWorkspacePermission: vi.fn(),
  createLoan: vi.fn(),
}));

vi.mock("@/lib/auth/get-current-user", () => ({
  getCurrentUser: mocks.getCurrentUser,
}));

vi.mock("@/lib/auth/get-active-workspace", () => ({
  getActiveWorkspace: mocks.getActiveWorkspace,
}));

vi.mock("@/lib/auth/require-workspace-permission", () => ({
  requireWorkspacePermission: mocks.requireWorkspacePermission,
}));

vi.mock("@/modules/loans/loan.service", () => ({
  createLoan: mocks.createLoan,
  LoanServiceError: class LoanServiceError extends Error {
    constructor(
      message: string,
      public readonly statusCode = 400
    ) {
      super(message);
      this.name = "LoanServiceError";
    }
  },
}));

import { LoanServiceError } from "@/modules/loans/loan.service";
import { POST } from "./route";

const IDS = {
  userId: "64b000000000000000000001",
  workspaceId: "64b000000000000000000002",
  loanAccountId: "64b000000000000000000003",
  disbursementAccountId: "64b000000000000000000004",
  loanId: "64b000000000000000000005",
  transactionId: "64b000000000000000000006",
  scheduleId: "64b000000000000000000007",
};

const validBody = {
  type: "payable",
  origin: "existing_balance",
  name: "Préstamo personal",
  counterparty: "Banco de prueba",
  accountId: IDS.loanAccountId,
  principalMinor: 50_000_000,
  currency: "cop",
  interestRate: "18.5",
  amortizationMethod: "french",
  paymentFrequency: "monthly",
  installmentCount: 12,
  firstPaymentDate: "2027-01-15T12:00:00.000Z",
  startDate: "2026-12-15T12:00:00.000Z",
  dueDate: "2027-12-15T12:00:00.000Z",
  notes: "Prueba de creación",
};

const serviceResult = {
  loan: {
    _id: IDS.loanId,
    workspaceId: IDS.workspaceId,
    accountId: IDS.loanAccountId,
    name: "Préstamo personal",
  },
  schedules: [
    {
      _id: IDS.scheduleId,
      loanId: IDS.loanId,
      installmentNumber: 1,
    },
  ],
  transaction: null,
};

function createRequest(body: unknown = validBody) {
  return new NextRequest("http://localhost/api/v1/loans", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function getJson(response: Response) {
  return response.json();
}

describe("POST /api/v1/loans", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.getCurrentUser.mockResolvedValue({
      _id: { toString: () => IDS.userId },
    });

    mocks.getActiveWorkspace.mockResolvedValue({
      workspace: {
        _id: { toString: () => IDS.workspaceId },
      },
    });

    mocks.requireWorkspacePermission.mockResolvedValue({
      authorized: true,
    });

    mocks.createLoan.mockResolvedValue(serviceResult);
  });

  it("debe crear un préstamo existente sin generar una transacción", async () => {
    const response = await POST(createRequest());
    const body = await getJson(response);

    expect(response.status).toBe(201);
    expect(body.success).toBe(true);
    expect(body.data.transaction).toBeNull();
    expect(body.data.loan.id).toBe(IDS.loanId);
    expect(body.data.schedules).toHaveLength(1);

    expect(mocks.createLoan).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: IDS.workspaceId,
        userId: IDS.userId,
        type: "payable",
        origin: "existing_balance",
        accountId: IDS.loanAccountId,
        principalMinor: 50_000_000,
        currency: "COP",
        interestRate: "18.5",
        installmentCount: 12,
        startDate: new Date(validBody.startDate),
        firstPaymentDate: new Date(validBody.firstPaymentDate),
        dueDate: new Date(validBody.dueDate),
      })
    );
  });

  it("debe crear un préstamo por cobrar con desembolso", async () => {
    mocks.createLoan.mockResolvedValue({
      ...serviceResult,
      loan: { ...serviceResult.loan, type: "receivable" },
      transaction: {
        _id: IDS.transactionId,
        type: "loan_disbursement",
      },
    });

    const body = {
      ...validBody,
      type: "receivable",
      origin: "new_disbursement",
      disbursementAccountId: IDS.disbursementAccountId,
    };

    const response = await POST(createRequest(body));
    const json = await getJson(response);

    expect(response.status).toBe(201);
    expect(json.data.transaction.id).toBe(IDS.transactionId);
    expect(mocks.createLoan).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "receivable",
        origin: "new_disbursement",
        disbursementAccountId: IDS.disbursementAccountId,
      })
    );
  });

  it("debe exigir autenticación", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);

    const response = await POST(createRequest());

    expect(response.status).toBe(401);
    expect(mocks.createLoan).not.toHaveBeenCalled();
  });

  it("debe exigir un workspace activo", async () => {
    mocks.getActiveWorkspace.mockResolvedValue(null);

    const response = await POST(createRequest());

    expect(response.status).toBe(404);
    expect(mocks.createLoan).not.toHaveBeenCalled();
  });

  it("debe exigir el permiso loans:create", async () => {
    mocks.requireWorkspacePermission.mockResolvedValue({
      authorized: false,
      reason: "FORBIDDEN",
    });

    const response = await POST(createRequest());

    expect(response.status).toBe(403);
    expect(mocks.requireWorkspacePermission).toHaveBeenCalledWith({
      workspaceId: IDS.workspaceId,
      permission: "loans:create",
    });
    expect(mocks.createLoan).not.toHaveBeenCalled();
  });

  it("debe devolver 401 si la autorización indica UNAUTHORIZED", async () => {
    mocks.requireWorkspacePermission.mockResolvedValue({
      authorized: false,
      reason: "UNAUTHORIZED",
    });

    const response = await POST(createRequest());

    expect(response.status).toBe(401);
  });

  it("debe rechazar un cuerpo que no sea un objeto", async () => {
    const response = await POST(createRequest([]));

    expect(response.status).toBe(400);
    expect(mocks.createLoan).not.toHaveBeenCalled();
  });

  it("debe rechazar propiedades no permitidas", async () => {
    const response = await POST(
      createRequest({ ...validBody, workspaceId: IDS.workspaceId })
    );
    const body = await getJson(response);

    expect(response.status).toBe(400);
    expect(body.message).toContain("workspaceId");
    expect(mocks.createLoan).not.toHaveBeenCalled();
  });

  it.each([
    ["type", ""],
    ["origin", ""],
    ["name", ""],
    ["counterparty", ""],
    ["accountId", ""],
    ["currency", ""],
    ["interestRate", ""],
    ["amortizationMethod", ""],
    ["paymentFrequency", ""],
    ["startDate", ""],
  ])("debe exigir el campo %s", async (field, value) => {
    const response = await POST(
      createRequest({ ...validBody, [field]: value })
    );

    expect(response.status).toBe(400);
    expect(mocks.createLoan).not.toHaveBeenCalled();
  });

  it("debe rechazar un tipo de préstamo inválido", async () => {
    const response = await POST(
      createRequest({ ...validBody, type: "credit" })
    );

    expect(response.status).toBe(400);
    expect(mocks.createLoan).not.toHaveBeenCalled();
  });

  it("debe rechazar un origen inválido", async () => {
    const response = await POST(
      createRequest({ ...validBody, origin: "unknown" })
    );

    expect(response.status).toBe(400);
    expect(mocks.createLoan).not.toHaveBeenCalled();
  });

  it("debe rechazar un método de amortización inválido", async () => {
    const response = await POST(
      createRequest({ ...validBody, amortizationMethod: "linear" })
    );

    expect(response.status).toBe(400);
  });

  it("debe rechazar una frecuencia de pago inválida", async () => {
    const response = await POST(
      createRequest({ ...validBody, paymentFrequency: "daily" })
    );

    expect(response.status).toBe(400);
  });

  it("debe rechazar un identificador de cuenta inválido", async () => {
    const response = await POST(
      createRequest({ ...validBody, accountId: "invalid" })
    );

    expect(response.status).toBe(400);
  });

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    "debe rechazar un capital inválido: %s",
    async (principalMinor) => {
      const response = await POST(
        createRequest({ ...validBody, principalMinor })
      );

      expect(response.status).toBe(400);
      expect(mocks.createLoan).not.toHaveBeenCalled();
    }
  );

  it("debe rechazar una moneda inválida", async () => {
    const response = await POST(
      createRequest({ ...validBody, currency: "PESO" })
    );

    expect(response.status).toBe(400);
  });

  it("debe rechazar una tasa E.A. inválida", async () => {
    const response = await POST(
      createRequest({ ...validBody, interestRate: "-5" })
    );

    expect(response.status).toBe(400);
  });

  it("debe rechazar una fecha de inicio inválida", async () => {
    const response = await POST(
      createRequest({ ...validBody, startDate: "fecha-invalida" })
    );

    expect(response.status).toBe(400);
    expect(mocks.createLoan).not.toHaveBeenCalled();
  });

  it("debe rechazar un número de cuotas no entero", async () => {
    const response = await POST(
      createRequest({ ...validBody, installmentCount: 2.5 })
    );

    expect(response.status).toBe(400);
  });

  it("debe rechazar abonos de capital inválidos", async () => {
    const response = await POST(
      createRequest({
        ...validBody,
        amortizationMethod: "variable_principal",
        principalPaymentsMinor: [100_000, 0, -10],
      })
    );

    expect(response.status).toBe(400);
  });

  it("debe rechazar notas superiores a 1000 caracteres", async () => {
    const response = await POST(
      createRequest({ ...validBody, notes: "a".repeat(1001) })
    );

    expect(response.status).toBe(400);
  });

  it("debe devolver error de negocio cuando createLoan falla", async () => {
    mocks.createLoan.mockRejectedValue(
      new LoanServiceError("La cuenta asociada no existe.", 400)
    );

    const response = await POST(createRequest());
    const body = await getJson(response);

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.message).toBe("La cuenta asociada no existe.");
  });

  it("debe devolver 500 ante un error inesperado de infraestructura", async () => {
    mocks.createLoan.mockRejectedValue(
      new Error("Database connection failed")
    );

    const response = await POST(createRequest());
    const body = await getJson(response);

    expect(response.status).toBe(500);
    expect(body.success).toBe(false);
    expect(body.message).toBe("Error interno al crear el préstamo.");
  });
});
