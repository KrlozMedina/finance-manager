
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getActiveWorkspace: vi.fn(),
  requireWorkspacePermission: vi.fn(),
  connectDB: vi.fn(),
  findAccount: vi.fn(),
  findLoans: vi.fn(),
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

vi.mock("@/lib/mongodb/connection", () => ({
  connectDB: mocks.connectDB,
}));

vi.mock("@/modules/accounts/account.model", () => ({
  AccountModel: {
    findOne: mocks.findAccount,
  },
}));

vi.mock("@/modules/loans/loan.model", () => ({
  LoanModel: {
    find: mocks.findLoans,
  },
}));

import { GET } from "./route";

const accountId = "507f1f77bcf86cd799439011";

const user = {
  _id: "507f191e810c19729de860ea",
};

const workspace = {
  _id: "507f191e810c19729de860eb",
};

const account = {
  _id: accountId,
  workspaceId: workspace._id,
  createdBy: user._id,
  type: "loan_liability",
};

const createContext = () => ({
  params: Promise.resolve({ accountId }),
});

describe("GET /api/v1/accounts/[accountId]/loans", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.getCurrentUser.mockResolvedValue(user);

    mocks.getActiveWorkspace.mockResolvedValue({
      workspace,
    });

    mocks.requireWorkspacePermission.mockResolvedValue({
      authorized: true,
    });

    mocks.connectDB.mockResolvedValue(undefined);

    mocks.findAccount.mockReturnValue({
      lean: vi.fn().mockResolvedValue(account),
    });

    mocks.findLoans.mockReturnValue({
      sort: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([]),
      }),
    });
  });

  it("debe devolver 401 si el usuario no está autenticado", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);

    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    expect(response.status).toBe(401);
  });

  it("debe devolver 404 si no existe workspace activo", async () => {
    mocks.getActiveWorkspace.mockResolvedValue(null);

    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    expect(response.status).toBe(404);
  });

  it("debe devolver 403 si no tiene permiso", async () => {
    mocks.requireWorkspacePermission.mockResolvedValue({
      authorized: false,
      reason: "FORBIDDEN",
    });

    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    expect(response.status).toBe(403);
  });

  it("debe devolver 400 si el identificador es inválido", async () => {
    const response = await GET(
      new Request("http://localhost"),
      {
        params: Promise.resolve({
          accountId: "invalid-id",
        }),
      }
    );

    expect(response.status).toBe(400);
  });

  it("debe devolver 404 si la cuenta no existe", async () => {
    mocks.findAccount.mockReturnValue({
      lean: vi.fn().mockResolvedValue(null),
    });

    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    expect(response.status).toBe(404);
  });

  it("debe devolver 400 si la cuenta no es de préstamo", async () => {
    mocks.findAccount.mockReturnValue({
      lean: vi.fn().mockResolvedValue({
        ...account,
        type: "bank",
      }),
    });

    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    expect(response.status).toBe(400);
  });

  it("debe devolver una lista vacía si no existen préstamos", async () => {
    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data).toEqual([]);
  });


  it("debe permitir consultar una cuenta privada de la que el usuario es propietario", async () => {
    mocks.findAccount.mockReturnValue({
      lean: vi.fn().mockResolvedValue({
        ...account,
        visibility: "private",
        createdBy: user._id,
      }),
    });

    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    expect(response.status).toBe(200);
    expect(mocks.findAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: accountId,
        workspaceId: workspace._id,
        status: "active",
        $or: [
          { visibility: "shared" },
          { createdBy: user._id },
        ],
      })
    );
  });

  it("debe consultar correctamente una cuenta loan_receivable", async () => {
    mocks.findAccount.mockReturnValue({
      lean: vi.fn().mockResolvedValue({
        ...account,
        type: "loan_receivable",
      }),
    });

    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    expect(response.status).toBe(200);
    expect(mocks.findLoans).toHaveBeenCalled();
  });

  it("debe filtrar los préstamos por workspace y cuenta", async () => {
    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    expect(response.status).toBe(200);
    expect(mocks.findLoans).toHaveBeenCalledWith({
      workspaceId: workspace._id,
      accountId: account._id,
    });
  });

  it("debe devolver los préstamos encontrados", async () => {
    const loan = {
      _id: "507f191e810c19729de860ec",
      workspaceId: workspace._id,
      accountId: account._id,
      disbursementAccountId: null,
      createdBy: user._id,
      name: "Préstamo de prueba",
      type: "payable",
    };

    mocks.findLoans.mockReturnValue({
      sort: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([loan]),
      }),
    });

    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({
      id: loan._id,
      name: loan.name,
      type: loan.type,
      workspaceId: workspace._id,
      accountId: account._id,
      disbursementAccountId: null,
      createdBy: user._id,
    });
  });

  it("debe devolver 500 si falla la conexión a MongoDB", async () => {
    mocks.connectDB.mockRejectedValue(
      new Error("Database connection failed")
    );

    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    expect(response.status).toBe(500);
  });

});
