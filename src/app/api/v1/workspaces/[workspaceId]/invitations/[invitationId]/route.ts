
import { NextResponse } from "next/server";

import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";
import { revokeInvitation } from "@/modules/workspaces/invitation.service";

interface RouteContext {
  params: Promise<{
    workspaceId: string;
    invitationId: string;
  }>;
}

export async function DELETE(
  _request: Request,
  { params }: RouteContext
) {
  try {
    const { workspaceId, invitationId } = await params;

    const access = await requireWorkspacePermission({
      workspaceId,
      permission: "members:invite",
    });

    if (!access.authorized) {
      return NextResponse.json(
        {
          success: false,
          message: "No tienes permiso para revocar invitaciones.",
        },
        {
          status: access.reason === "UNAUTHORIZED" ? 401 : 403,
        }
      );
    }

    const invitation = await revokeInvitation(
      workspaceId,
      invitationId,
      access.user._id.toString()
    );

    return NextResponse.json({
      success: true,
      message: "Invitación revocada correctamente.",
      data: {
        id: invitation._id.toString(),
        email: invitation.email,
        role: invitation.role,
        status: invitation.status,
        revokedAt: invitation.revokedAt,
      },
    });
  } catch (error) {
    console.error("[DELETE WORKSPACE INVITATION]", error);

    const message =
      error instanceof Error ? error.message : "";

    const errors: Record<string, { status: number; message: string }> = {
      INVALID_WORKSPACE_ID: {
        status: 400,
        message: "ID de workspace inválido.",
      },
      INVALID_INVITATION_ID: {
        status: 400,
        message: "ID de invitación inválido.",
      },
      INVALID_REQUESTER_ID: {
        status: 400,
        message: "Usuario solicitante inválido.",
      },
      INVITATION_REVOKE_FORBIDDEN: {
        status: 403,
        message: "No tienes permiso para revocar invitaciones.",
      },
      INVITATION_NOT_FOUND: {
        status: 404,
        message: "No se encontró la invitación.",
      },
      INVITATION_EXPIRED: {
        status: 410,
        message: "La invitación ya expiró.",
      },
      INVITATION_NOT_PENDING: {
        status: 409,
        message: "La invitación ya no está pendiente.",
      },
    };

    const response = errors[message];

    return NextResponse.json(
      {
        success: false,
        message: response?.message ?? "Error al revocar la invitación.",
      },
      { status: response?.status ?? 500 }
    );
  }
}
