
import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/get-current-user";
import { getActiveWorkspace } from "@/lib/auth/get-active-workspace";
import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";
import { connectDB } from "@/lib/mongodb/connection";
import { AccountModel } from "@/modules/accounts/account.model";
import { LedgerEntryModel } from "@/modules/transactions/ledger-entry.model";

export async function GET() {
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

    const workspaceId = active.workspace._id;

    const access = await requireWorkspacePermission({
      workspaceId: workspaceId.toString(),
      permission: "accounts:read",
    });

    if (!access.authorized) {
      return NextResponse.json(
        {
          success: false,
          message: "No tienes permiso para consultar cuentas.",
        },
        {
          status: access.reason === "UNAUTHORIZED" ? 401 : 403,
        }
      );
    }

    await connectDB();

    const accounts = await AccountModel.find({
      workspaceId,
      status: "active",
      $or: [
        { visibility: "shared" },
        { createdBy: user._id },
      ],
    })
      .select(
        "workspaceId name institution type currency initialBalanceMinor openingDate visibility details status createdBy createdAt updatedAt"
      )
      .sort({ createdAt: 1, _id: 1 })
      .lean();

    if (!accounts.length) {
      return NextResponse.json({
        success: true,
        data: [],
      });
    }

    const accountIds = accounts.map((account) => account._id);

    const balances = await LedgerEntryModel.aggregate([
      {
        $match: {
          workspaceId,
          accountId: { $in: accountIds },
        },
      },
      {
        $group: {
          _id: "$accountId",
          balanceMinor: { $sum: "$amountMinor" },
        },
      },
    ]);

    const balanceMap = new Map(
      balances.map((item) => [
        item._id.toString(),
        item.balanceMinor,
      ])
    );

    return NextResponse.json({
      success: true,
      data: accounts.map((account) => ({
        ...account,
        id: account._id.toString(),
        workspaceId: account.workspaceId.toString(),
        createdBy: account.createdBy.toString(),
        balanceMinor: balanceMap.get(account._id.toString()) ?? 0,
      })),
    });
  } catch (error) {
    console.error("[GET /api/v1/accounts/summary]", error);

    return NextResponse.json(
      {
        success: false,
        message: "Error al consultar el resumen de cuentas.",
      },
      { status: 500 }
    );
  }
}
