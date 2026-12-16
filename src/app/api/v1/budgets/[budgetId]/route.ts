
import mongoose from "mongoose";
import { NextResponse } from "next/server";

import { getActiveWorkspace } from "@/lib/auth/get-active-workspace";
import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";

import {
  BudgetServiceError,
  updateBudget,
} from "@/modules/budgets/budget.service";

interface RouteContext {
  params: Promise<{
    budgetId: string;
  }>;
}

interface UpdateBudgetBody {
  amountMinor?: number;
  status?: "active";
}

async function authorize(
  workspaceId: string,
  permission: "budgets:update" | "budgets:delete"
) {
  const authorization = await requireWorkspacePermission({
    workspaceId,
    permission,
  });

  if (!authorization.authorized) {
    return NextResponse.json(
      {
        success: false,
        message:
          permission === "budgets:delete"
            ? "No tienes permisos para archivar presupuestos."
            : "No tienes permisos para actualizar presupuestos.",
      },
      {
        status:
          authorization.reason === "UNAUTHORIZED" ? 401 : 403,
      }
    );
  }

  return null;
}

// PATCH: actualizar el límite o reactivar un presupuesto.
export async function PATCH(
  request: Request,
  { params }: RouteContext
) {
  try {
    const activeWorkspace = await getActiveWorkspace();

    if (!activeWorkspace) {
      return NextResponse.json(
        {
          success: false,
          message: "No tienes un workspace activo.",
        },
        { status: 400 }
      );
    }

    const workspaceId = activeWorkspace.workspace._id.toString();
    const { budgetId } = await params;

    if (!mongoose.isValidObjectId(budgetId)) {
      return NextResponse.json(
        {
          success: false,
          message: "El identificador del presupuesto no es válido.",
        },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "El cuerpo de la petición no es válido.",
        },
        { status: 400 }
      );
    }

    const fields = Object.keys(body);
    const allowedFields = ["amountMinor", "status"];

    if (
      fields.length === 0 ||
      fields.some((field) => !allowedFields.includes(field))
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Los campos enviados no son válidos.",
        },
        { status: 400 }
      );
    }

    const { amountMinor, status } = body as UpdateBudgetBody;

    if (
      amountMinor !== undefined &&
      (
        typeof amountMinor !== "number" ||
        !Number.isSafeInteger(amountMinor) ||
        amountMinor <= 0
      )
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "El límite debe ser un entero seguro mayor que cero.",
        },
        { status: 400 }
      );
    }

    if (status !== undefined && status !== "active") {
      return NextResponse.json(
        {
          success: false,
          message: "Solo puedes reactivar presupuestos desde esta operación.",
        },
        { status: 400 }
      );
    }

    const authorizationError = await authorize(
      workspaceId,
      "budgets:update"
    );

    if (authorizationError) return authorizationError;

    const budget = await updateBudget({
      workspaceId,
      budgetId,
      amountMinor,
      status,
    });

    return NextResponse.json({
      success: true,
      message:
        status === "active"
          ? "Presupuesto actualizado y reactivado correctamente."
          : "Presupuesto actualizado correctamente.",
      data: {
        budgetId: budget._id.toString(),
        amountMinor: budget.amountMinor,
        currency: budget.currency,
        status: budget.status,
        updatedAt: budget.updatedAt,
      },
    });
  } catch (error) {
    if (error instanceof BudgetServiceError) {
      return NextResponse.json(
        {
          success: false,
          message: error.message,
        },
        { status: error.statusCode }
      );
    }

    console.error("[PATCH /api/v1/budgets]", error);

    return NextResponse.json(
      {
        success: false,
        message: "Error al actualizar el presupuesto.",
      },
      { status: 500 }
    );
  }
}

// DELETE: archivar un presupuesto.
export async function DELETE(
  _request: Request,
  { params }: RouteContext
) {
  try {
    const activeWorkspace = await getActiveWorkspace();

    if (!activeWorkspace) {
      return NextResponse.json(
        {
          success: false,
          message: "No tienes un workspace activo.",
        },
        { status: 400 }
      );
    }

    const workspaceId = activeWorkspace.workspace._id.toString();
    const { budgetId } = await params;

    if (!mongoose.isValidObjectId(budgetId)) {
      return NextResponse.json(
        {
          success: false,
          message: "El identificador del presupuesto no es válido.",
        },
        { status: 400 }
      );
    }

    const authorizationError = await authorize(
      workspaceId,
      "budgets:delete"
    );

    if (authorizationError) return authorizationError;

    const budget = await updateBudget({
      workspaceId,
      budgetId,
      status: "archived",
    });

    return NextResponse.json({
      success: true,
      message: "Presupuesto archivado correctamente.",
      data: {
        budgetId: budget._id.toString(),
        status: budget.status,
        updatedAt: budget.updatedAt,
      },
    });
  } catch (error) {
    if (error instanceof BudgetServiceError) {
      return NextResponse.json(
        {
          success: false,
          message: error.message,
        },
        { status: error.statusCode }
      );
    }

    console.error("[DELETE /api/v1/budgets]", error);

    return NextResponse.json(
      {
        success: false,
        message: "Error al archivar el presupuesto.",
      },
      { status: 500 }
    );
  }
}
