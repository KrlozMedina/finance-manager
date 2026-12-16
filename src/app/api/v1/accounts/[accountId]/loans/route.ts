
import mongoose from "mongoose";
import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/get-current-user";
import { getActiveWorkspace } from "@/lib/auth/get-active-workspace";
import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";
import { connectDB } from "@/lib/mongodb/connection";

import { AccountModel } from "@/modules/accounts/account.model";
import { LoanModel } from "@/modules/loans/loan.model";

type RouteContext = {
  params: Promise<{ accountId: string }>;
};

// GET: consultar préstamos asociados a una cuenta.
export async function GET(
  _request: Request,
  { params }: RouteContext
) {
  try {
    // 1. Validar usuario.
    const user = await getCurrentUser();

    if (!user) {
      return NextResponse.json(
        { success: false, message: "Debes iniciar sesión." },
        { status: 401 }
      );
    }

    // 2. Obtener workspace activo.
    const active = await getActiveWorkspace();

    if (!active) {
      return NextResponse.json(
        { success: false, message: "No tienes un workspace activo." },
        { status: 404 }
      );
    }

    // 3. Validar permisos.
    const access = await requireWorkspacePermission({
      workspaceId: active.workspace._id.toString(),
      permission: "loans:read",
    });

    if (!access.authorized) {
      return NextResponse.json(
        {
          success: false,
          message: "No tienes permiso para consultar préstamos.",
        },
        {
          status: access.reason === "UNAUTHORIZED" ? 401 : 403,
        }
      );
    }

    // 4. Validar identificador.
    const { accountId } = await params;

    if (!mongoose.Types.ObjectId.isValid(accountId)) {
      return NextResponse.json(
        { success: false, message: "El identificador no es válido." },
        { status: 400 }
      );
    }

    await connectDB();

    // 5. Verificar que la cuenta sea accesible.
    const account = await AccountModel.findOne({
      _id: accountId,
      workspaceId: active.workspace._id,
      status: "active",
      $or: [
        { visibility: "shared" },
        { createdBy: user._id },
      ],
    }).lean();

    if (!account) {
      return NextResponse.json(
        { success: false, message: "Cuenta no encontrada." },
        { status: 404 }
      );
    }

    // 6. Verificar que sea una cuenta de préstamo.
    if (
      account.type !== "loan_liability" &&
      account.type !== "loan_receivable"
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "La cuenta no corresponde a un préstamo.",
        },
        { status: 400 }
      );
    }

    // 7. Consultar préstamos asociados.
    const loans = await LoanModel.find({
      workspaceId: active.workspace._id,
      accountId: account._id,
    })
      .sort({ createdAt: -1 })
      .lean();

    return NextResponse.json({
      success: true,
      data: loans.map((loan) => ({
        ...loan,
        // Importe contractual de otros cargos por cuota (unidades menores).
        // Compatibilidad con préstamos creados antes de incorporar este campo.
        otherChargesMinor: loan.otherChargesMinor ?? 0,
        id: loan._id.toString(),
        workspaceId: loan.workspaceId.toString(),
        accountId: loan.accountId.toString(),
        disbursementAccountId:
          loan.disbursementAccountId?.toString() ?? null,
        createdBy: loan.createdBy.toString(),
      })),
    });
  } catch (error) {
    console.error(
      "[GET /api/v1/accounts/[accountId]/loans]",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message: "Error al consultar los préstamos de la cuenta.",
      },
      { status: 500 }
    );
  }
}
