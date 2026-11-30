
import { Types } from "mongoose";
import { NextResponse } from "next/server";

import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";

import {
  suspendMember,
  updateMemberRole,
} from "@/modules/workspaces/membership.service";

interface RouteContext {
  params: Promise<{
    workspaceId: string;
    userId: string;
  }>;
}

export async function PATCH(
  request: Request,
  { params }: RouteContext
) {
  try {
    const { workspaceId, userId } = await params;

    if (!Types.ObjectId.isValid(userId)) {
      return NextResponse.json(
        {
          success: false,
          message: "ID de usuario inválido.",
        },
        { status: 400 }
      );
    }

    const access = await requireWorkspacePermission({
      workspaceId,
      permission: "members:update",
    });

    if (!access.authorized) {
      return NextResponse.json(
        {
          success: false,
          message:
            access.reason === "UNAUTHORIZED"
              ? "No autorizado."
              : "No tienes permisos para modificar miembros.",
        },
        {
          status: access.reason === "UNAUTHORIZED" ? 401 : 403,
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

    const newRole = body.role;

    if (
      typeof newRole !== "string" ||
      !["ADMIN", "EDITOR", "VIEWER"].includes(newRole)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "El rol indicado no es válido.",
        },
        { status: 400 }
      );
    }

    const membership = await updateMemberRole(
      workspaceId,
      userId,
      access.user._id.toString(),
      newRole as "ADMIN" | "EDITOR" | "VIEWER"
    );

    return NextResponse.json({
      success: true,
      message: "Rol actualizado correctamente.",
      data: {
        userId: membership.userId.toString(),
        role: membership.role,
      },
    });
  } catch (error) {
    console.error("[WORKSPACE MEMBERS PATCH]", error);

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
      INVALID_TARGET_USER_ID: {
        message: "El usuario destino no es válido.",
        status: 400,
      },
      INVALID_REQUESTER_ID: {
        message: "El usuario solicitante no es válido.",
        status: 400,
      },
      INVALID_MEMBER_ROLE: {
        message: "El rol indicado no es válido.",
        status: 400,
      },
      WORKSPACE_NOT_FOUND: {
        message: "No se encontró el workspace.",
        status: 404,
      },
      MEMBERSHIP_NOT_FOUND: {
        message: "No se encontró el miembro activo.",
        status: 404,
      },
      MEMBERSHIP_UPDATE_FORBIDDEN: {
        message: "No tienes permisos para modificar este miembro.",
        status: 403,
      },
      ADMIN_CANNOT_ASSIGN_ADMIN: {
        message: "Un administrador no puede asignar el rol ADMIN.",
        status: 403,
      },
      OWNER_ROLE_REQUIRES_TRANSFER: {
        message: "La propiedad debe transferirse mediante el proceso correspondiente.",
        status: 403,
      },
      MEMBERSHIP_UPDATE_FAILED: {
        message: "No se pudo actualizar el miembro.",
        status: 500,
      },
    };

    const knownError = errors[errorCode];

    if (knownError) {
      return NextResponse.json(
        {
          success: false,
          message: knownError.message,
        },
        { status: knownError.status }
      );
    }

    return NextResponse.json(
      {
        success: false,
        message: "Error interno al actualizar el rol.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  { params }: RouteContext
) {
  try {
    const { workspaceId, userId } = await params;

    if (!Types.ObjectId.isValid(userId)) {
      return NextResponse.json(
        {
          success: false,
          message: "ID de usuario inválido.",
        },
        { status: 400 }
      );
    }

    const access = await requireWorkspacePermission({
      workspaceId,
      permission: "members:remove",
    });

    if (!access.authorized) {
      return NextResponse.json(
        {
          success: false,
          message:
            access.reason === "UNAUTHORIZED"
              ? "No autorizado."
              : "No tienes permisos para retirar miembros.",
        },
        {
          status: access.reason === "UNAUTHORIZED" ? 401 : 403,
        }
      );
    }

    const requesterId = access.user._id.toString();

    if (new Types.ObjectId(requesterId).equals(new Types.ObjectId(userId))) {
      return NextResponse.json(
        {
          success: false,
          message:
            "No puedes retirarte a ti mismo desde este endpoint.",
        },
        { status: 400 }
      );
    }

    const membership = await suspendMember(
      workspaceId,
      userId,
      requesterId
    );

    if (!membership) {
      return NextResponse.json(
        {
          success: false,
          message: "No se pudo retirar al miembro.",
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Miembro retirado correctamente.",
      data: {
        userId: membership.userId.toString(),
        status: membership.status,
      },
    });
  } catch (error) {
    console.error("[WORKSPACE MEMBERS DELETE]", error);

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
      INVALID_TARGET_USER_ID: {
        message: "El usuario destino no es válido.",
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
      MEMBERSHIP_NOT_FOUND: {
        message: "No se encontró el miembro activo.",
        status: 404,
      },
      MEMBERSHIP_SUSPEND_FORBIDDEN: {
        message: "No tienes permisos para retirar a este miembro.",
        status: 403,
      },
      OWNER_CANNOT_BE_SUSPENDED: {
        message: "No puedes retirar al propietario del workspace.",
        status: 403,
      },
      MEMBERSHIP_SUSPEND_FAILED: {
        message: "No se pudo retirar al miembro.",
        status: 500,
      },
    };

    const knownError = errors[errorCode];

    if (knownError) {
      return NextResponse.json(
        {
          success: false,
          message: knownError.message,
        },
        { status: knownError.status }
      );
    }

    return NextResponse.json(
      {
        success: false,
        message: "Error interno al retirar al miembro.",
      },
      { status: 500 }
    );
  }
}
