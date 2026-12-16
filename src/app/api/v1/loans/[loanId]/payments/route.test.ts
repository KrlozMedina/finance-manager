import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { LoanPaymentServiceError } from "@/modules/loans/loan-payment.errors";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getActiveWorkspace: vi.fn(),
  requireWorkspacePermission: vi.fn(),
  registerLoanPayment: vi.fn(),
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

vi.mock("@/modules/loans/loan-payment.service", () => ({
  registerLoanPayment: mocks.registerLoanPayment,
}));

import { POST } from "./route";

const USER_ID = "64b000000000000000000001";
const WORKSPACE_ID = "64b000000000000000000002";
const LOAN_ID = "64b000000000000000000003";
const PAYMENT_ACCOUNT_ID = "64b000000000000000000004";
const SCHEDULE_ID = "64b000000000000000000005";

const validBody = {
  paymentAccountId: PAYMENT_ACCOUNT_ID,
  paymentDate: "2026-12-08T15:00:00.000Z",
  allocations: [
    {
      allocationType: "installment",
      scheduleId: SCHEDULE_ID,
      principalMinor: 80000,
      interestMinor: 10000,
      otherChargesMinor: 0,
    },
  ],
  notes: "Pago de prueba",
  idempotencyKey: "loan-payment-test-001",
};

const serviceResult = {
  transaction: {
    _id: "64b000000000000000000011",
    type: "loan_repayment",
    amountMinor: 90000,
  },
  payment: {
    _id: "64b000000000000000000012",
    allocations: [],
  },
  loan: {
    _id: LOAN_ID,
    outstandingPrincipalMinor: 120000,
  },
};

function createRequest(
  body: unknown = validBody,
  headers?: Record<string, string>
) {
  return new NextRequest(
    `http://localhost/api/v1/loans/${LOAN_ID}/payments`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    }
  );
}

function createContext(loanId = LOAN_ID) {
  return {
    params: Promise.resolve({ loanId }),
  };
}

async function getJson(response: Response) {
  return response.json();
}

describe("POST /api/v1/loans/[loanId]/payments", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.getCurrentUser.mockResolvedValue({
      _id: { toString: () => USER_ID },
    });

    mocks.getActiveWorkspace.mockResolvedValue({
      workspace: {
        _id: { toString: () => WORKSPACE_ID },
      },
    });

    mocks.requireWorkspacePermission.mockResolvedValue({
      authorized: true,
    });

    mocks.registerLoanPayment.mockResolvedValue(serviceResult);
  });

  it("debe devolver 401 si el usuario no está autenticado", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);

    const response = await POST(
      createRequest(),
      createContext()
    );

    expect(response.status).toBe(401);
    expect(await getJson(response)).toMatchObject({
      success: false,
      message: "Debes iniciar sesión.",
    });
    expect(mocks.registerLoanPayment).not.toHaveBeenCalled();
  });

  it("debe devolver 404 si no existe un workspace activo", async () => {
    mocks.getActiveWorkspace.mockResolvedValue(null);

    const response = await POST(
      createRequest(),
      createContext()
    );

    expect(response.status).toBe(404);
    expect(mocks.registerLoanPayment).not.toHaveBeenCalled();
  });

  it("debe devolver 403 si el usuario no tiene permiso", async () => {
    mocks.requireWorkspacePermission.mockResolvedValue({
      authorized: false,
      reason: "FORBIDDEN",
    });

    const response = await POST(
      createRequest(),
      createContext()
    );

    expect(response.status).toBe(403);
    expect(mocks.requireWorkspacePermission).toHaveBeenCalledWith({
      workspaceId: WORKSPACE_ID,
      permission: "loans:update",
    });
    expect(mocks.registerLoanPayment).not.toHaveBeenCalled();
  });

  it("debe devolver 401 si el control de permisos indica UNAUTHORIZED", async () => {
    mocks.requireWorkspacePermission.mockResolvedValue({
      authorized: false,
      reason: "UNAUTHORIZED",
    });

    const response = await POST(
      createRequest(),
      createContext()
    );

    expect(response.status).toBe(401);
  });

  it("debe devolver 400 si el ID del préstamo no es válido", async () => {
    const response = await POST(
      createRequest(),
      createContext("invalid-id")
    );

    expect(response.status).toBe(400);
    expect(mocks.registerLoanPayment).not.toHaveBeenCalled();
  });

  it("debe devolver 400 si el cuerpo no es un objeto", async () => {
    const response = await POST(
      createRequest(null),
      createContext()
    );

    expect(response.status).toBe(400);
  });

  it("debe rechazar campos no permitidos", async () => {
    const response = await POST(
      createRequest({
        ...validBody,
        workspaceId: WORKSPACE_ID,
      }),
      createContext()
    );

    expect(response.status).toBe(400);
    expect(mocks.registerLoanPayment).not.toHaveBeenCalled();
  });

  it("debe devolver 400 si la cuenta de pago no es válida", async () => {
    const response = await POST(
      createRequest({
        ...validBody,
        paymentAccountId: "invalid-id",
      }),
      createContext()
    );

    expect(response.status).toBe(400);
  });

  it("debe devolver 400 si la fecha no es válida", async () => {
    const response = await POST(
      createRequest({
        ...validBody,
        paymentDate: "fecha-invalida",
      }),
      createContext()
    );

    expect(response.status).toBe(400);
  });

  it("debe devolver 400 si no hay asignaciones", async () => {
    const response = await POST(
      createRequest({
        ...validBody,
        allocations: [],
      }),
      createContext()
    );

    expect(response.status).toBe(400);
  });

  it("debe devolver 400 si una asignación contiene importes inválidos", async () => {
    const response = await POST(
      createRequest({
        ...validBody,
        allocations: [
          {
            ...validBody.allocations[0],
            principalMinor: -100,
          },
        ],
      }),
      createContext()
    );

    expect(response.status).toBe(400);
  });

  it("debe rechazar los identificadores de categorías obsoletos", async () => {
    const response = await POST(
      createRequest({
        ...validBody,
        allocations: [
          {
            ...validBody.allocations[0],
            interestCategoryId: "64b000000000000000000006",
            otherChargesCategoryId: "64b000000000000000000006",
          },
        ],
      }),
      createContext()
    );

    expect(response.status).toBe(400);
    expect(mocks.registerLoanPayment).not.toHaveBeenCalled();
  });

  it("debe devolver 400 si una asignación contiene campos desconocidos", async () => {
    const response = await POST(
      createRequest({
        ...validBody,
        allocations: [
          {
            ...validBody.allocations[0],
            workspaceId: WORKSPACE_ID,
          },
        ],
      }),
      createContext()
    );

    expect(response.status).toBe(400);
  });

  it("debe registrar el pago y devolver 201", async () => {
    const response = await POST(
      createRequest(),
      createContext()
    );

    expect(response.status).toBe(201);
    expect(await getJson(response)).toMatchObject({
      success: true,
      data: {
        transaction: {
          type: "loan_repayment",
          amountMinor: 90000,
        },
        payment: {
          allocations: [],
        },
        loan: {
          outstandingPrincipalMinor: 120000,
        },
      },
    });
  });

  it("debe aceptar una asignación manual sin cronograma", async () => {
    const manualBody = {
      ...validBody,
      allocations: [
        {
          allocationType: "manual",
          principalMinor: 50000,
          interestMinor: 5000,
          otherChargesMinor: 1000,
            },
      ],
    };

    const response = await POST(
      createRequest(manualBody),
      createContext()
    );

    expect(response.status).toBe(201);
    expect(mocks.registerLoanPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        allocations: manualBody.allocations,
      })
    );
  });

  it("debe rechazar una asignación manual asociada a un cronograma", async () => {
    const response = await POST(
      createRequest({
        ...validBody,
        allocations: [
          {
            allocationType: "manual",
            scheduleId: SCHEDULE_ID,
            principalMinor: 50000,
            interestMinor: 5000,
            otherChargesMinor: 0,
                },
        ],
      }),
      createContext()
    );

    expect(response.status).toBe(400);
    expect(mocks.registerLoanPayment).not.toHaveBeenCalled();
  });

  it("debe obtener workspaceId y userId del contexto autenticado", async () => {
    await POST(createRequest(), createContext());

    expect(mocks.registerLoanPayment).toHaveBeenCalledWith({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      loanId: LOAN_ID,
      paymentAccountId: PAYMENT_ACCOUNT_ID,
      paymentDate: new Date(validBody.paymentDate),
      allocations: validBody.allocations,
      notes: "Pago de prueba",
      idempotencyKey: "loan-payment-test-001",
    });
  });

  it("debe devolver 400 si no se proporciona una clave de idempotencia", async () => {
    const response = await POST(
      createRequest({
        ...validBody,
        idempotencyKey: undefined,
      }),
      createContext()
    );

    expect(response.status).toBe(400);
    expect(await getJson(response)).toMatchObject({
      success: false,
      message: "Debes proporcionar una clave de idempotencia válida.",
    });
    expect(mocks.registerLoanPayment).not.toHaveBeenCalled();
  });

  it("debe aceptar la clave de idempotencia desde el encabezado", async () => {
    const response = await POST(
      createRequest(
        { ...validBody, idempotencyKey: undefined },
        { "Idempotency-Key": "header-idempotency-001" }
      ),
      createContext()
    );

    expect(response.status).toBe(201);
    expect(mocks.registerLoanPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: "header-idempotency-001",
      })
    );
  });

  it("debe devolver 400 si las claves del encabezado y cuerpo no coinciden", async () => {
    const response = await POST(
      createRequest(validBody, {
        "Idempotency-Key": "different-key",
      }),
      createContext()
    );

    expect(response.status).toBe(400);
    expect(mocks.registerLoanPayment).not.toHaveBeenCalled();
  });

  it("debe devolver el status de un error tipado del servicio", async () => {
    mocks.registerLoanPayment.mockRejectedValue(
      new LoanPaymentServiceError(
        "El préstamo no existe.",
        "LOAN_NOT_FOUND",
        404
      )
    );

    const response = await POST(
      createRequest(),
      createContext()
    );

    expect(response.status).toBe(404);
    expect(await getJson(response)).toMatchObject({
      success: false,
      message: "El préstamo no existe.",
      code: "LOAN_NOT_FOUND",
    });
  });

  it("debe devolver 409 si MongoDB detecta una clave duplicada", async () => {
    mocks.registerLoanPayment.mockRejectedValue({
      code: 11000,
      keyPattern: {
        workspaceId: 1,
        idempotencyKey: 1,
      },
    });

    const response = await POST(
      createRequest(),
      createContext()
    );

    expect(response.status).toBe(409);
    expect(await getJson(response)).toMatchObject({
      success: false,
      code: "IDEMPOTENCY_CONFLICT",
    });
  });

  it("debe devolver 500 ante un error inesperado", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    mocks.registerLoanPayment.mockRejectedValue(
      new Error("Unexpected database failure")
    );

    const response = await POST(
      createRequest(),
      createContext()
    );

    expect(response.status).toBe(500);
    expect(await getJson(response)).toMatchObject({
      success: false,
      message: "Error al registrar el pago del préstamo.",
    });

    consoleError.mockRestore();
  });
});
