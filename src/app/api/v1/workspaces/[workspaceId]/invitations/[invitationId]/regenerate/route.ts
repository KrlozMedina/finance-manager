
import { NextResponse } from "next/server";

import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";

import {
  regenerateInvitationToken,
} from "@/modules/workspaces/invitation.service";

interface RouteContext {
  params: Promise<{
    workspaceId: string;
    invitationId: string;
  }>;
}

// POST: regenerar el token de una invitación.
export async function POST(
  request: Request,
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
          message: "No tienes permiso para regenerar invitaciones.",
        },
        {
          status: access.reason === "UNAUTHORIZED" ? 401 : 403,
        }
      );
    }

    const result = await regenerateInvitationToken({
      workspaceId,
      invitationId,
      requesterId: access.user._id.toString(),
    });

    const baseUrl =
      process.env.APP_URL ||
      process.env.AUTH_URL ||
      process.env.NEXTAUTH_URL ||
      new URL(request.url).origin;

    const invitationUrl = new URL(
      `/invitations/accept?token=${encodeURIComponent(result.token)}`,
      baseUrl
    ).toString();

    return NextResponse.json({
      success: true,
      message: "El enlace de invitación se regeneró correctamente.",
      data: {
        ...result.invitation,
        invitationUrl,
      },
    });
  } catch (error) {
    console.error(
      "[POST REGENERATE WORKSPACE INVITATION]",
      error
    );

    const errorCode =
      error instanceof Error ? error.message : "";

    const errors: Record<
      string,
      { message: string; status: number }
    > = {
      INVALID_WORKSPACE_ID: {
        message: "El workspace no es válido.",
        status: 400,
      },
      INVALID_INVITATION_ID: {
        message: "La invitación no es válida.",
        status: 400,
      },
      INVALID_REQUESTER_ID: {
        message: "El usuario solicitante no es válido.",
        status: 400,
      },
      WORKSPACE_NOT_FOUND: {
        message: "No se encontró el workspace.",
        status: 404,
      },
      INVITATION_NOT_FOUND: {
        message: "No se encontró la invitación.",
        status: 404,
      },
      INVITATION_REGENERATE_FORBIDDEN: {
        message: "No tienes permiso para regenerar invitaciones.",
        status: 403,
      },
      ONLY_OWNER_CAN_INVITE_ADMIN: {
        message: "Solo el propietario puede gestionar invitaciones de administradores.",
        status: 403,
      },
      MEMBER_INVITATIONS_DISABLED: {
        message: "Las invitaciones están deshabilitadas para los administradores.",
        status: 403,
      },
      INVITATION_EXPIRED: {
        message: "La invitación ha expirado. Debes crear una nueva.",
        status: 409,
      },
      INVITATION_NOT_PENDING: {
        message: "Solo se pueden regenerar invitaciones pendientes.",
        status: 409,
      },
      INVITATION_REGENERATION_CONFLICT: {
        message: "La invitación cambió durante la operación. Inténtalo nuevamente.",
        status: 409,
      },
    };

    const knownError = errors[errorCode];

    return NextResponse.json(
      {
        success: false,
        message:
          knownError?.message ??
          "Error interno al regenerar la invitación.",
      },
      {
        status: knownError?.status ?? 500,
      }
    );
  }
}
