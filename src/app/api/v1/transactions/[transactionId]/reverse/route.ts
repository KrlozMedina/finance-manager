import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/get-current-user";
import { getActiveWorkspace } from "@/lib/auth/get-active-workspace";
import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";

import {
  reverseFinancialTransaction,
  TransactionServiceError,
} from "@/modules/transactions/transaction.service";

interface RouteContext {
  params: Promise<{
    transactionId: string;
  }>;
}

// POST: reversión completa de ingresos, gastos y transferencias confirmadas.
export async function POST(
  request: Request,
  { params }: RouteContext
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { success: false, message: "Debes iniciar sesión." },
        { status: 401 }
      );
    }

    const active = await getActiveWorkspace();
    if (!active) {
      return NextResponse.json(
        { success: false, message: "No tienes un workspace activo." },
        { status: 404 }
      );
    }

    const workspaceId = active.workspace._id.toString();
    const access = await requireWorkspacePermission({
      workspaceId,
      permission: "transactions:update",
    });
    if (!access.authorized) {
      return NextResponse.json(
        { success: false, message: "No tienes permiso para revertir movimientos." },
        { status: access.reason === "UNAUTHORIZED" ? 401 : 403 }
      );
    }

    const { transactionId } = await params;
    if (!/^[a-f\d]{24}$/i.test(transactionId)) {
      return NextResponse.json(
        { success: false, message: "El identificador del movimiento no es válido." },
        { status: 400 }
      );
    }

    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, message: "El cuerpo de la petición no es válido." },
        { status: 400 }
      );
    }

    const data = body as Record<string, unknown>;
    const unknownFields = Object.keys(data).filter(
      (field) => !["reason", "idempotencyKey"].includes(field)
    );
    if (unknownFields.length > 0) {
      return NextResponse.json(
        { success: false, message: `Campos no permitidos: ${unknownFields.join(", ")}` },
        { status: 400 }
      );
    }

    if (typeof data.reason !== "string" ||
        data.reason.trim().length < 5 || data.reason.trim().length > 500) {
      return NextResponse.json(
        { success: false, message: "El motivo debe tener entre 5 y 500 caracteres." },
        { status: 400 }
      );
    }
    if (typeof data.idempotencyKey !== "string" ||
        data.idempotencyKey.trim().length < 8 || data.idempotencyKey.trim().length > 128) {
      return NextResponse.json(
        { success: false, message: "La clave de idempotencia debe tener entre 8 y 128 caracteres." },
        { status: 400 }
      );
    }

    const result = await reverseFinancialTransaction({
      workspaceId,
      userId: user._id.toString(),
      transactionId,
      reason: data.reason,
      idempotencyKey: data.idempotencyKey,
    });

    return NextResponse.json(
      {
        success: true,
        message: result.duplicate
          ? "La reversión ya había sido registrada."
          : "Movimiento revertido correctamente.",
        data: { ...result.transaction, id: result.transaction._id.toString() },
        duplicate: result.duplicate,
      },
      { status: result.duplicate ? 200 : 201 }
    );
  } catch (error) {
    if (error instanceof TransactionServiceError) {
      return NextResponse.json(
        { success: false, message: error.message },
        { status: error.status }
      );
    }
    console.error("[POST /api/v1/transactions/[transactionId]/reverse]", error);
    return NextResponse.json(
      { success: false, message: "Error al revertir el movimiento." },
      { status: 500 }
    );
  }
}
