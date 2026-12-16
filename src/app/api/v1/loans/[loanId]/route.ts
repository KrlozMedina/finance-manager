import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/get-current-user";
import { getActiveWorkspace } from "@/lib/auth/get-active-workspace";
import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";
import {
  LoanServiceError,
  updateLoan,
} from "@/modules/loans/loan.service";

type RouteContext = {
  params: Promise<{ loanId: string }>;
};

type UpdateLoanBody = {
  name?: string;
  counterparty?: string;
  notes?: string | null;
  otherChargesMinor?: number;
};

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;
const ALLOWED_FIELDS = [
  "name",
  "counterparty",
  "notes",
  "otherChargesMinor",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function serializeDocument(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as unknown;
}

function validationError(message: string, status = 400) {
  return NextResponse.json({ success: false, message }, { status });
}

// PATCH: actualizar únicamente los datos descriptivos de un préstamo.
export async function PATCH(request: Request, context: RouteContext) {
  try {
    const user = await getCurrentUser();

    if (!user) {
      return validationError("Debes iniciar sesión.", 401);
    }

    const active = await getActiveWorkspace();

    if (!active) {
      return validationError("No tienes un workspace activo.", 404);
    }

    const workspaceId = active.workspace._id.toString();
    const access = await requireWorkspacePermission({
      workspaceId,
      permission: "loans:update",
    });

    if (!access.authorized) {
      return validationError(
        "No tienes permiso para editar préstamos.",
        access.reason === "UNAUTHORIZED" ? 401 : 403,
      );
    }

    const { loanId } = await context.params;

    if (!OBJECT_ID_REGEX.test(loanId)) {
      return validationError("El identificador del préstamo no es válido.");
    }

    const body: unknown = await request.json().catch(() => null);

    if (!isRecord(body)) {
      return validationError("El cuerpo de la petición no es válido.");
    }

    const unknownFields = Object.keys(body).filter(
      (field) => !ALLOWED_FIELDS.includes(field as (typeof ALLOWED_FIELDS)[number]),
    );

    if (unknownFields.length > 0) {
      return validationError(
        `Campos no permitidos: ${unknownFields.join(", ")}`,
      );
    }

    if (Object.keys(body).length === 0) {
      return validationError("Debes indicar al menos un campo para actualizar.");
    }

    const updates: UpdateLoanBody = {};

    if (Object.prototype.hasOwnProperty.call(body, "name")) {
      if (typeof body.name !== "string" || body.name.trim().length < 2 || body.name.trim().length > 120) {
        return validationError("El nombre debe tener entre 2 y 120 caracteres.");
      }
      updates.name = body.name.trim();
    }

    if (Object.prototype.hasOwnProperty.call(body, "counterparty")) {
      if (
        typeof body.counterparty !== "string" ||
        body.counterparty.trim().length < 1 ||
        body.counterparty.trim().length > 120
      ) {
        return validationError("La contraparte debe tener entre 1 y 120 caracteres.");
      }
      updates.counterparty = body.counterparty.trim();
    }

    if (Object.prototype.hasOwnProperty.call(body, "notes")) {
      if (body.notes !== null && typeof body.notes !== "string") {
        return validationError("Las notas deben ser texto o null.");
      }
      if (typeof body.notes === "string" && body.notes.trim().length > 1000) {
        return validationError("Las notas no pueden superar los 1000 caracteres.");
      }
      updates.notes = typeof body.notes === "string" ? body.notes.trim() || null : null;
    }

    if (Object.prototype.hasOwnProperty.call(body, "otherChargesMinor")) {
      if (
        typeof body.otherChargesMinor !== "number" ||
        !Number.isSafeInteger(body.otherChargesMinor) ||
        body.otherChargesMinor < 0
      ) {
        return validationError(
          "Los otros cargos por cuota deben ser un entero seguro igual o mayor que cero.",
        );
      }

      updates.otherChargesMinor = body.otherChargesMinor;
    }

    const loan = await updateLoan({
      workspaceId,
      loanId,
      ...updates,
    });

    return NextResponse.json({
      success: true,
      message: "Préstamo actualizado correctamente.",
      data: { loan: serializeDocument(loan) },
    });
  } catch (error) {
    if (error instanceof LoanServiceError) {
      return NextResponse.json(
        { success: false, message: error.message },
        { status: error.statusCode },
      );
    }

    console.error("[PATCH /api/v1/loans/[loanId]]", error);
    return NextResponse.json(
      { success: false, message: "Error al actualizar el préstamo." },
      { status: 500 },
    );
  }
}
