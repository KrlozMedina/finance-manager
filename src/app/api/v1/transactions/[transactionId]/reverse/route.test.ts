import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getActiveWorkspace: vi.fn(),
  requireWorkspacePermission: vi.fn(),
  reverseFinancialTransaction: vi.fn(),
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

const { MockTransactionServiceError } = vi.hoisted(() => {
  class MockTransactionServiceError extends Error {
    status: number;

    constructor(message: string, status: number) {
      super(message);
      this.name = "TransactionServiceError";
      this.status = status;
    }
  }

  return { MockTransactionServiceError };
});

vi.mock("@/modules/transactions/transaction.service", () => ({
  reverseFinancialTransaction: mocks.reverseFinancialTransaction,
  TransactionServiceError: MockTransactionServiceError,
}));

import { POST } from "./route";

const USER_ID = "64b000000000000000000001";
const WORKSPACE_ID = "64b000000000000000000002";
const TRANSACTION_ID = "64b000000000000000000003";
const INVALID_TRANSACTION_ID = "not-an-object-id";
const REASON = "Registro duplicado por error";
const IDEMPOTENCY_KEY = "reverse-request-001";

const transactionIdObject = {
  _id: { toString: () => "64b000000000000000000004" },
  type: "reversal",
  reversalOf: TRANSACTION_ID,
  reversalReason: REASON,
};

function createRequest(body: unknown) {
  return new NextRequest(
    `http://localhost/api/v1/transactions/${TRANSACTION_ID}/reverse`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
}

function createContext(transactionId = TRANSACTION_ID) {
  return {
    params: Promise.resolve({ transactionId }),
  };
}

async function getJson(response: Response) {
  return response.json();
}

describe("POST /api/v1/transactions/[transactionId]/reverse", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.getCurrentUser.mockResolvedValue({
      _id: { toString: () => USER_ID },
    });

    mocks.getActiveWorkspace.mockResolvedValue({
      workspace: { _id: { toString: () => WORKSPACE_ID } },
    });

    mocks.requireWorkspacePermission.mockResolvedValue({
      authorized: true,
    });

    mocks.reverseFinancialTransaction.mockResolvedValue({
      transaction: transactionIdObject,
      duplicate: false,
    });
  });

  it("devuelve 401 si el usuario no está autenticado", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);

    const response = await POST(createRequest({
      reason: REASON,
      idempotencyKey: IDEMPOTENCY_KEY,
    }), createContext());

    expect(response.status).toBe(401);
    expect(await getJson(response)).toMatchObject({
      success: false,
      message: "Debes iniciar sesión.",
    });
    expect(mocks.getActiveWorkspace).not.toHaveBeenCalled();
    expect(mocks.reverseFinancialTransaction).not.toHaveBeenCalled();
  });

  it("devuelve 404 si no existe un workspace activo", async () => {
    mocks.getActiveWorkspace.mockResolvedValue(null);

    const response = await POST(createRequest({
      reason: REASON,
      idempotencyKey: IDEMPOTENCY_KEY,
    }), createContext());

    expect(response.status).toBe(404);
    expect(mocks.reverseFinancialTransaction).not.toHaveBeenCalled();
  });

  it("devuelve 401 si la autorización informa una sesión no válida", async () => {
    mocks.requireWorkspacePermission.mockResolvedValue({
      authorized: false,
      reason: "UNAUTHORIZED",
    });

    const response = await POST(createRequest({
      reason: REASON,
      idempotencyKey: IDEMPOTENCY_KEY,
    }), createContext());

    expect(response.status).toBe(401);
    expect(mocks.requireWorkspacePermission).toHaveBeenCalledWith({
      workspaceId: WORKSPACE_ID,
      permission: "transactions:update",
    });
    expect(mocks.reverseFinancialTransaction).not.toHaveBeenCalled();
  });

  it("devuelve 403 si el usuario no tiene permiso para actualizar movimientos", async () => {
    mocks.requireWorkspacePermission.mockResolvedValue({
      authorized: false,
      reason: "FORBIDDEN",
    });

    const response = await POST(createRequest({
      reason: REASON,
      idempotencyKey: IDEMPOTENCY_KEY,
    }), createContext());

    expect(response.status).toBe(403);
    expect(mocks.reverseFinancialTransaction).not.toHaveBeenCalled();
  });

  it("devuelve 400 si el identificador de la transacción no es válido", async () => {
    const response = await POST(createRequest({
      reason: REASON,
      idempotencyKey: IDEMPOTENCY_KEY,
    }), createContext(INVALID_TRANSACTION_ID));

    expect(response.status).toBe(400);
    expect(mocks.reverseFinancialTransaction).not.toHaveBeenCalled();
  });

  it("devuelve 400 si el cuerpo no es un objeto JSON válido", async () => {
    const request = new Request(
      `http://localhost/api/v1/transactions/${TRANSACTION_ID}/reverse`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{invalid-json",
      },
    );

    const response = await POST(request, createContext());

    expect(response.status).toBe(400);
    expect(mocks.reverseFinancialTransaction).not.toHaveBeenCalled();
  });

  it("rechaza campos que no están permitidos", async () => {
    const response = await POST(createRequest({
      reason: REASON,
      idempotencyKey: IDEMPOTENCY_KEY,
      amountMinor: 1000,
    }), createContext());

    expect(response.status).toBe(400);
    expect((await getJson(response)).message).toContain("amountMinor");
    expect(mocks.reverseFinancialTransaction).not.toHaveBeenCalled();
  });

  it("rechaza un motivo con menos de cinco caracteres", async () => {
    const response = await POST(createRequest({
      reason: "No",
      idempotencyKey: IDEMPOTENCY_KEY,
    }), createContext());

    expect(response.status).toBe(400);
    expect(mocks.reverseFinancialTransaction).not.toHaveBeenCalled();
  });

  it("rechaza un motivo superior a 500 caracteres", async () => {
    const response = await POST(createRequest({
      reason: "x".repeat(501),
      idempotencyKey: IDEMPOTENCY_KEY,
    }), createContext());

    expect(response.status).toBe(400);
    expect(mocks.reverseFinancialTransaction).not.toHaveBeenCalled();
  });

  it("rechaza una clave de idempotencia menor de ocho caracteres", async () => {
    const response = await POST(createRequest({
      reason: REASON,
      idempotencyKey: "short",
    }), createContext());

    expect(response.status).toBe(400);
    expect(mocks.reverseFinancialTransaction).not.toHaveBeenCalled();
  });

  it("rechaza una clave de idempotencia superior a 128 caracteres", async () => {
    const response = await POST(createRequest({
      reason: REASON,
      idempotencyKey: "k".repeat(129),
    }), createContext());

    expect(response.status).toBe(400);
    expect(mocks.reverseFinancialTransaction).not.toHaveBeenCalled();
  });

  it("crea una reversión y devuelve 201", async () => {
    const response = await POST(createRequest({
      reason: REASON,
      idempotencyKey: IDEMPOTENCY_KEY,
    }), createContext());

    expect(response.status).toBe(201);
    expect(await getJson(response)).toMatchObject({
      success: true,
      message: "Movimiento revertido correctamente.",
      duplicate: false,
      data: {
        id: "64b000000000000000000004",
        type: "reversal",
        reversalOf: TRANSACTION_ID,
      },
    });

    expect(mocks.reverseFinancialTransaction).toHaveBeenCalledWith({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      transactionId: TRANSACTION_ID,
      reason: REASON,
      idempotencyKey: IDEMPOTENCY_KEY,
    });
  });

  it("devuelve 200 cuando la reversión ya había sido registrada", async () => {
    mocks.reverseFinancialTransaction.mockResolvedValue({
      transaction: transactionIdObject,
      duplicate: true,
    });

    const response = await POST(createRequest({
      reason: REASON,
      idempotencyKey: IDEMPOTENCY_KEY,
    }), createContext());

    expect(response.status).toBe(200);
    expect(await getJson(response)).toMatchObject({
      success: true,
      message: "La reversión ya había sido registrada.",
      duplicate: true,
    });
  });

  it("devuelve el estado definido por TransactionServiceError", async () => {
    mocks.reverseFinancialTransaction.mockRejectedValue(
      new MockTransactionServiceError("La transacción ya fue revertida.", 409),
    );

    const response = await POST(createRequest({
      reason: REASON,
      idempotencyKey: IDEMPOTENCY_KEY,
    }), createContext());

    expect(response.status).toBe(409);
    expect(await getJson(response)).toMatchObject({
      success: false,
      message: "La transacción ya fue revertida.",
    });
  });

  it("devuelve 500 ante un error inesperado del servicio", async () => {
    mocks.reverseFinancialTransaction.mockRejectedValue(
      new Error("Database connection failed"),
    );

    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await POST(createRequest({
      reason: REASON,
      idempotencyKey: IDEMPOTENCY_KEY,
    }), createContext());

    expect(response.status).toBe(500);
    expect(await getJson(response)).toMatchObject({
      success: false,
      message: "Error al revertir el movimiento.",
    });

    consoleError.mockRestore();
  });
});
