
import { NextResponse } from "next/server";

import { getActiveWorkspace } from "@/lib/auth/get-active-workspace";
import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";

import {
  BudgetServiceError,
  createBudget,
  getBudgetExecutions,
} from "@/modules/budgets/budget.service";

// GET: consultar la ejecución de presupuestos de un periodo.
export async function GET(request: Request) {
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

    const authorization = await requireWorkspacePermission({
      workspaceId,
      permission: "budgets:read",
    });

    if (!authorization.authorized) {
      return NextResponse.json(
        {
          success: false,
          message: "No tienes permisos para consultar presupuestos.",
        },
        {
          status:
            authorization.reason === "UNAUTHORIZED" ? 401 : 403,
        }
      );
    }

    const { searchParams } = new URL(request.url);
    const period = searchParams.get("period");
    const includeArchivedParam = searchParams.get("includeArchived");

    if (
      includeArchivedParam !== null &&
      includeArchivedParam !== "true" &&
      includeArchivedParam !== "false"
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "El parámetro includeArchived debe ser true o false.",
        },
        { status: 400 }
      );
    }

    const includeArchived = includeArchivedParam === "true";

    if (!period || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
      return NextResponse.json(
        {
          success: false,
          message: "Debes proporcionar un periodo válido (YYYY-MM).",
        },
        { status: 400 }
      );
    }

    const budgets = await getBudgetExecutions(
      workspaceId,
      period,
      includeArchived
    );

    return NextResponse.json({
      success: true,
      message: "Presupuestos consultados correctamente.",
      data: budgets,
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

    console.error("[GET /api/v1/budgets]", error);

    return NextResponse.json(
      {
        success: false,
        message: "Error al consultar los presupuestos.",
      },
      { status: 500 }
    );
  }
}

// POST: crear un presupuesto.
export async function POST(request: Request) {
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

    const authorization = await requireWorkspacePermission({
      workspaceId,
      permission: "budgets:create",
    });

    if (!authorization.authorized) {
      return NextResponse.json(
        {
          success: false,
          message: "No tienes permisos para crear presupuestos.",
        },
        {
          status:
            authorization.reason === "UNAUTHORIZED" ? 401 : 403,
        }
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

    const allowedFields = [
      "categoryId",
      "period",
      "amountMinor",
      "currency",
    ];

    const bodyFields = Object.keys(body);

    if (
      bodyFields.length !== allowedFields.length ||
      bodyFields.some((field) => !allowedFields.includes(field))
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Los campos enviados no son válidos.",
        },
        { status: 400 }
      );
    }

    const {
      categoryId,
      period,
      amountMinor,
      currency,
    } = body as Record<string, unknown>;

    if (typeof categoryId !== "string") {
      return NextResponse.json(
        {
          success: false,
          message: "La categoría es obligatoria.",
        },
        { status: 400 }
      );
    }

    if (
      typeof period !== "string" ||
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "El periodo debe tener formato YYYY-MM.",
        },
        { status: 400 }
      );
    }

    if (
      typeof amountMinor !== "number" ||
      !Number.isSafeInteger(amountMinor) ||
      amountMinor <= 0
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "El importe debe ser un entero seguro mayor que cero.",
        },
        { status: 400 }
      );
    }

    if (
      typeof currency !== "string" ||
      !/^[A-Za-z]{3}$/.test(currency)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "El código de moneda no es válido.",
        },
        { status: 400 }
      );
    }

    const budget = await createBudget({
      workspaceId,
      userId: activeWorkspace.user._id.toString(),
      categoryId,
      period,
      amountMinor,
      currency,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Presupuesto creado correctamente.",
        data: {
          budgetId: budget._id.toString(),
          categoryId: budget.categoryId.toString(),
          period: budget.period,
          amountMinor: budget.amountMinor,
          currency: budget.currency,
          timezone: budget.timezone,
          status: budget.status,
          createdAt: budget.createdAt,
        },
      },
      { status: 201 }
    );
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

    console.error("[POST /api/v1/budgets]", error);

    return NextResponse.json(
      {
        success: false,
        message: "Error al crear el presupuesto.",
      },
      { status: 500 }
    );
  }
}
