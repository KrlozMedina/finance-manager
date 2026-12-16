import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { LoanServiceError } from "@/modules/loans/loan.service";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getActiveWorkspace: vi.fn(),
  requireWorkspacePermission: vi.fn(),
  updateLoan: vi.fn(),
}));

vi.mock("@/lib/auth/get-current-user", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/auth/get-active-workspace", () => ({ getActiveWorkspace: mocks.getActiveWorkspace }));
vi.mock("@/lib/auth/require-workspace-permission", () => ({ requireWorkspacePermission: mocks.requireWorkspacePermission }));
vi.mock("@/modules/loans/loan.service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/loans/loan.service")>();
  return { ...actual, updateLoan: mocks.updateLoan };
});
vi.mock("@/lib/mongodb/connection", () => ({
  connectDB: vi.fn(),
}));

import { PATCH } from "./route";

const USER_ID = "64b000000000000000000001";
const WORKSPACE_ID = "64b000000000000000000002";
const LOAN_ID = "64b000000000000000000003";

function createRequest(body: unknown) {
  return new NextRequest(`http://localhost/api/v1/loans/${LOAN_ID}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function createContext(loanId = LOAN_ID) {
  return { params: Promise.resolve({ loanId }) };
}

async function getJson(response: Response) {
  return response.json();
}

describe("PATCH /api/v1/loans/[loanId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCurrentUser.mockResolvedValue({ _id: { toString: () => USER_ID } });
    mocks.getActiveWorkspace.mockResolvedValue({ workspace: { _id: { toString: () => WORKSPACE_ID } } });
    mocks.requireWorkspacePermission.mockResolvedValue({ authorized: true });
    mocks.updateLoan.mockResolvedValue({ _id: LOAN_ID, name: "Préstamo editado" });
  });

  it("actualiza los campos descriptivos y devuelve el préstamo", async () => {
    const response = await PATCH(createRequest({ name: "Préstamo editado", counterparty: "Banco" }), createContext());
    expect(response.status).toBe(200);
    expect(await getJson(response)).toMatchObject({ success: true, data: { loan: { name: "Préstamo editado" } } });
    expect(mocks.updateLoan).toHaveBeenCalledWith({ workspaceId: WORKSPACE_ID, loanId: LOAN_ID, name: "Préstamo editado", counterparty: "Banco" });
  });

  it("exige autenticación", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const response = await PATCH(createRequest({ name: "Nombre válido" }), createContext());
    expect(response.status).toBe(401);
    expect(mocks.updateLoan).not.toHaveBeenCalled();
  });

  it("exige permiso loans:update", async () => {
    mocks.requireWorkspacePermission.mockResolvedValue({ authorized: false, reason: "FORBIDDEN" });
    const response = await PATCH(createRequest({ name: "Nombre válido" }), createContext());
    expect(response.status).toBe(403);
    expect(mocks.requireWorkspacePermission).toHaveBeenCalledWith({ workspaceId: WORKSPACE_ID, permission: "loans:update" });
    expect(mocks.updateLoan).not.toHaveBeenCalled();
  });

  it("rechaza un identificador inválido", async () => {
    const response = await PATCH(createRequest({ name: "Nombre válido" }), createContext("bad-id"));
    expect(response.status).toBe(400);
    expect(mocks.updateLoan).not.toHaveBeenCalled();
  });

  it("rechaza campos que no son editables", async () => {
    const response = await PATCH(createRequest({ principalMinor: 100000 }), createContext());
    expect(response.status).toBe(400);
    expect(mocks.updateLoan).not.toHaveBeenCalled();
  });

  it("rechaza un cuerpo vacío", async () => {
    const response = await PATCH(createRequest({}), createContext());
    expect(response.status).toBe(400);
  });

  it("permite limpiar las notas", async () => {
    const response = await PATCH(createRequest({ notes: "   " }), createContext());
    expect(response.status).toBe(200);
    expect(mocks.updateLoan).toHaveBeenCalledWith({ workspaceId: WORKSPACE_ID, loanId: LOAN_ID, notes: null });
  });

  it("propaga errores de negocio del servicio", async () => {
    mocks.updateLoan.mockRejectedValue(new LoanServiceError("No se encontró el préstamo activo.", 404));
    const response = await PATCH(createRequest({ name: "Nombre válido" }), createContext());
    expect(response.status).toBe(404);
    expect(await getJson(response)).toMatchObject({ success: false, message: "No se encontró el préstamo activo." });
  });
});
