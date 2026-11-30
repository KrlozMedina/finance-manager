
import { NextResponse } from "next/server";

import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";
import { transferOwnership } from "@/modules/workspaces/membership.service";

import { Types } from "mongoose";
interface RouteContext {
  params: Promise<{
    workspaceId: string;
  }>;
}

export async function POST(
  request: Request,
  { params }: RouteContext
) {
  try {
    const { workspaceId } = await params;

    const access = await requireWorkspacePermission({
      workspaceId,
      permission: "workspace:transfer",
    });

    if (!access.authorized) {
      return NextResponse.json(
        {
          success: false,
          message: "No tienes permisos para transferir la propiedad.",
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

    const { targetUserId, confirmation } = body as {
      targetUserId?: unknown;
      confirmation?: unknown;
    };

    if (typeof targetUserId !== "string") {
      return NextResponse.json(
        {
          success: false,
          message: "El usuario destino no es válido.",
        },
        { status: 400 }
      );
    }

    if (!Types.ObjectId.isValid(targetUserId)) {
      return NextResponse.json(
        {
          success: false,
          message: "El usuario destino no es válido.",
        },
        { status: 400 }
      );
    }

    if (confirmation !== "TRANSFER_OWNERSHIP") {
      return NextResponse.json(
        {
          success: false,
          message: "Debes confirmar explícitamente la transferencia.",
        },
        { status: 400 }
      );
    }

    const result = await transferOwnership(
      workspaceId,
      targetUserId,
      access.user._id.toString()
    );

    return NextResponse.json({
      success: true,
      message: "Propiedad transferida correctamente.",
      data: {
        previousOwner: {
          userId: result.previousOwnerId,
          role: "ADMIN",
        },
        newOwner: {
          userId: result.newOwnerId,
          role: "OWNER",
        },
      },
    });
  } catch (error) {
    console.error("[WORKSPACE OWNERSHIP TRANSFER]", error);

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
      INVALID_NEW_OWNER_ID: {
        message: "El usuario destino no es válido.",
        status: 400,
      },
      INVALID_REQUESTER_ID: {
        message: "El usuario solicitante no es válido.",
        status: 400,
      },
      USER_ALREADY_OWNER: {
        message: "Ya eres el propietario de este workspace.",
        status: 400,
      },
      ONLY_OWNER_CAN_TRANSFER: {
        message: "Solo el propietario actual puede transferir la propiedad.",
        status: 403,
      },
      NEW_OWNER_NOT_ACTIVE_MEMBER: {
        message: "El usuario destino no es miembro activo del workspace.",
        status: 404,
      },
      WORKSPACE_NOT_FOUND: {
        message: "No se encontró el workspace.",
        status: 404,
      },
      OWNERSHIP_TRANSFER_FAILED: {
        message: "No se pudo transferir la propiedad.",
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
        message: "Error al transferir la propiedad.",
      },
      { status: 500 }
    );
  }
}
