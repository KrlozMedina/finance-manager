
import mongoose from "mongoose";
import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/get-current-user";
import { getActiveWorkspace } from "@/lib/auth/get-active-workspace";
import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";
import { connectDB } from "@/lib/mongodb/connection";

import { LoanModel } from "@/modules/loans/loan.model";
import LoanScheduleModel from "@/modules/loans/loan-schedule.model";

type RouteContext = {
  params: Promise<{ loanId: string }>;
};

// GET: consultar el cronograma vigente de un préstamo.
export async function GET(
  _request: Request,
  { params }: RouteContext
) {
  try {
    const user = await getCurrentUser();

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          message: "Debes iniciar sesión.",
        },
        { status: 401 }
      );
    }

    const active = await getActiveWorkspace();

    if (!active) {
      return NextResponse.json(
        {
          success: false,
          message: "No tienes un workspace activo.",
        },
        { status: 404 }
      );
    }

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

    const { loanId } = await params;

    if (!mongoose.Types.ObjectId.isValid(loanId)) {
      return NextResponse.json(
        {
          success: false,
          message: "El identificador del préstamo no es válido.",
        },
        { status: 400 }
      );
    }

    await connectDB();

    const loan = await LoanModel.findOne({
      _id: loanId,
      workspaceId: active.workspace._id,
    }).lean();

    if (!loan) {
      return NextResponse.json(
        {
          success: false,
          message: "Préstamo no encontrado.",
        },
        { status: 404 }
      );
    }

    const currentScheduleVersion = loan.currentScheduleVersion;

    if (
      !Number.isSafeInteger(currentScheduleVersion) ||
      currentScheduleVersion < 1
    ) {
      console.error(
        "[GET /api/v1/loans/[loanId]/schedules]",
        "El préstamo tiene una versión de cronograma inválida."
      );

      return NextResponse.json(
        {
          success: false,
          message: "El cronograma del préstamo no está disponible.",
        },
        { status: 500 }
      );
    }

    const schedules = await LoanScheduleModel.find({
      workspaceId: active.workspace._id,
      loanId: loan._id,
      scheduleVersion: currentScheduleVersion,
    })
      .sort({ installmentNumber: 1 })
      .lean();

    return NextResponse.json({
      success: true,
      data: {
        loanId: loan._id.toString(),
        currentScheduleVersion,
        totalInstallments: schedules.length,
        schedules: schedules.map((schedule) => ({
          ...schedule,
          id: schedule._id.toString(),
          workspaceId: schedule.workspaceId.toString(),
          loanId: schedule.loanId.toString(),
          createdBy: schedule.createdBy.toString(),
        })),
      },
    });
  } catch (error) {
    console.error(
      "[GET /api/v1/loans/[loanId]/schedules]",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message: "Error al consultar el cronograma del préstamo.",
      },
      { status: 500 }
    );
  }
}
