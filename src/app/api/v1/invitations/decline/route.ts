
import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/get-current-user";

import {
  declineInvitation,
} from "@/modules/workspaces/invitation.service";

type DeclineResult =
  | {
      status: "declined";
      workspaceId: string;
    }
  | {
      status: "not_found" | "expired" | "email_mismatch";
    };

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          message: "Debes iniciar sesión para rechazar una invitación.",
        },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      typeof body.token !== "string" ||
      !/^[a-f0-9]{64}$/i.test(body.token)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "El token de invitación no es válido.",
        },
        { status: 400 }
      );
    }

    const result = await declineInvitation(
      body.token,
      user._id.toString()
    );

    const finalResult = result as DeclineResult;

    switch (finalResult.status) {
      case "declined":
        return NextResponse.json({
          success: true,
          message: "Invitación rechazada correctamente.",
          data: {
            workspaceId: finalResult.workspaceId,
          },
        });

      case "expired":
        return NextResponse.json(
          {
            success: false,
            message: "La invitación ha expirado.",
          },
          { status: 410 }
        );

      case "email_mismatch":
        return NextResponse.json(
          {
            success: false,
            message: "Tu correo electrónico no coincide con la invitación.",
          },
          { status: 403 }
        );

      default:
        return NextResponse.json(
          {
            success: false,
            message: "La invitación no existe o ya fue utilizada.",
          },
          { status: 404 }
        );
    }
  } catch (error) {
    console.error("[POST /api/v1/invitations/decline]", error);

    const errorCode =
      error instanceof Error ? error.message : "";

    if (errorCode === "INVALID_INVITATION_TOKEN") {
      return NextResponse.json(
        {
          success: false,
          message: "El token de invitación no es válido.",
        },
        { status: 400 }
      );
    }

    if (errorCode === "USER_NOT_FOUND_OR_INACTIVE") {
      return NextResponse.json(
        {
          success: false,
          message: "El usuario no existe o está inactivo.",
        },
        { status: 403 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        message: "Error al rechazar la invitación.",
      },
      { status: 500 }
    );
  }
}
