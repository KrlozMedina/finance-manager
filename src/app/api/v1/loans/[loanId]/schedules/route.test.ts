
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getActiveWorkspace: vi.fn(),
  requireWorkspacePermission: vi.fn(),
  connectDB: vi.fn(),
  findLoan: vi.fn(),
  findSchedules: vi.fn(),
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

vi.mock("@/modules/loans/loan.model", () => ({
  LoanModel: {
    findOne: mocks.findLoan,
  },
}));

vi.mock("@/modules/loans/loan-schedule.model", () => ({
  default: {
    find: mocks.findSchedules,
  },
}));

import { GET } from "./route";

const loanId = "507f1f77bcf86cd799439011";
const workspaceId = "507f191e810c19729de860eb";
const userId = "507f191e810c19729de860ea";

const user = { _id: userId };
const workspace = { _id: workspaceId };

const loan = {
  _id: loanId,
  workspaceId,
  currentScheduleVersion: 2,
  status: "active",
};

const createContext = () => ({
  params: Promise.resolve({ loanId }),
});

const createSchedule = () => ({
  _id: "507f191e810c19729de860ec",
  workspaceId,
  loanId,
  createdBy: userId,
  installmentNumber: 1,
  scheduleVersion: 2,
  dueDate: new Date("2027-01-15T00:00:00.000Z"),
  principalMinor: 100000,
  interestMinor: 10000,
  otherChargesMinor: 0,
  principalPaidMinor: 0,
  interestPaidMinor: 0,
  otherChargesPaidMinor: 0,
  balanceAfterMinor: 900000,
  status: "pending",
});

describe("GET /api/v1/loans/[loanId]/schedules", () => {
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

    mocks.findLoan.mockReturnValue({
      lean: vi.fn().mockResolvedValue(loan),
    });

    mocks.findSchedules.mockReturnValue({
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
          loanId: "invalid-id",
        }),
      }
    );

    expect(response.status).toBe(400);
    expect(mocks.connectDB).not.toHaveBeenCalled();
  });

  it("debe devolver 404 si el préstamo no existe en el workspace", async () => {
    mocks.findLoan.mockReturnValue({
      lean: vi.fn().mockResolvedValue(null),
    });

    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    expect(response.status).toBe(404);

    expect(mocks.findLoan).toHaveBeenCalledWith({
      _id: loanId,
      workspaceId,
    });
  });

  it("debe consultar únicamente la versión vigente", async () => {
    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    expect(response.status).toBe(200);

    expect(mocks.findSchedules).toHaveBeenCalledWith({
      workspaceId,
      loanId,
      scheduleVersion: 2,
    });
  });

  it("debe devolver las cuotas ordenadas por número", async () => {
    const firstSchedule = createSchedule();

    const secondSchedule = {
      ...createSchedule(),
      _id: "507f191e810c19729de860ed",
      installmentNumber: 2,
    };

    mocks.findSchedules.mockReturnValue({
      sort: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([
          firstSchedule,
          secondSchedule,
        ]),
      }),
    });

    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.totalInstallments).toBe(2);
    expect(body.data.schedules[0].installmentNumber).toBe(1);
    expect(body.data.schedules[1].installmentNumber).toBe(2);
  });

  it("debe devolver correctamente los identificadores serializados", async () => {
    mocks.findSchedules.mockReturnValue({
      sort: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([createSchedule()]),
      }),
    });

    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    const body = await response.json();

    expect(response.status).toBe(200);

    expect(body.data.schedules[0]).toMatchObject({
      id: "507f191e810c19729de860ec",
      workspaceId,
      loanId,
      createdBy: userId,
      scheduleVersion: 2,
    });
  });

  it("debe devolver una lista vacía si no existen cuotas", async () => {
    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.totalInstallments).toBe(0);
    expect(body.data.schedules).toEqual([]);
  });

  it("debe devolver 500 si la versión del cronograma es inválida", async () => {
    mocks.findLoan.mockReturnValue({
      lean: vi.fn().mockResolvedValue({
        ...loan,
        currentScheduleVersion: 0,
      }),
    });

    const response = await GET(
      new Request("http://localhost"),
      createContext()
    );

    expect(response.status).toBe(500);
    expect(mocks.findSchedules).not.toHaveBeenCalled();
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
