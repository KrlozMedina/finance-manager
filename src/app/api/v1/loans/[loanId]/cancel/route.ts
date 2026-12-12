
import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/get-current-user";
import { getActiveWorkspace } from "@/lib/auth/get-active-workspace";
import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";

import {
  cancelLoan,
  LoanServiceError,
} from "@/modules/loans/loan.service";

interface RouteContext {
  params: Promise<{
    loanId: string;
  }>;
}

export async function POST(
  _request: Request,
  { params }: RouteContext,
) {
  try {
    // 1. Autenticación
    const user = await getCurrentUser();

    if (!user) {
      return NextResponse.json(
        { success: false, message: "Debes iniciar sesión." },
        { status: 401 },
      );
    }

    // 2. Workspace activo
    const active = await getActiveWorkspace();

    if (!active) {
      return NextResponse.json(
        {
          success: false,
          message: "No tienes un workspace activo.",
        },
        { status: 404 },
      );
    }

    const workspaceId = active.workspace._id.toString();

    // 3. Permisos
    const access = await requireWorkspacePermission({
      workspaceId,
      permission: "loans:update",
    });

    if (!access.authorized) {
      return NextResponse.json(
        {
          success: false,
          message: "No tienes permiso para cancelar préstamos.",
        },
        {
          status: access.reason === "UNAUTHORIZED" ? 401 : 403,
        },
      );
    }

    // 4. Validar identificador
    const { loanId } = await params;

    if (!/^[a-f\d]{24}$/i.test(loanId)) {
      return NextResponse.json(
        {
          success: false,
          message: "El identificador del préstamo no es válido.",
        },
        { status: 400 },
      );
    }

    // 5. Ejecutar cancelación
    const result = await cancelLoan({
      workspaceId,
      userId: user._id.toString(),
      loanId,
    });

    // 6. Respuesta
    return NextResponse.json(
      {
        success: true,
        message: "Préstamo cancelado correctamente.",
        data: {
          loan: JSON.parse(JSON.stringify(result.loan)),
          reversals: JSON.parse(
            JSON.stringify(result.reversals),
          ),
        },
      },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof LoanServiceError) {
      return NextResponse.json(
        {
          success: false,
          message: error.message,
        },
        { status: error.statusCode },
      );
    }

    console.error(
      "[POST /api/v1/loans/[loanId]/cancel]",
      error,
    );

    return NextResponse.json(
      {
        success: false,
        message: "Error al cancelar el préstamo.",
      },
      { status: 500 },
    );
  }
}
