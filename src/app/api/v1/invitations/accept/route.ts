
import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/get-current-user";
import { acceptInvitation } from "@/modules/workspaces/invitation.service";

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          message: "Debes iniciar sesión para aceptar una invitación.",
        },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      typeof body.token !== "string"
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Debes proporcionar un token válido.",
        },
        { status: 400 }
      );
    }

    const result = await acceptInvitation(
      body.token,
      user._id.toString()
    );

    switch (result.status) {
      case "accepted":
        return NextResponse.json({
          success: true,
          message: "Invitación aceptada correctamente.",
          data: {
            workspaceId: result.workspaceId,
            role: result.role,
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

      case "already_member":
        return NextResponse.json(
          {
            success: false,
            message: "Ya perteneces a este workspace.",
          },
          { status: 409 }
        );

      case "invalid_owner_membership":
        return NextResponse.json(
          {
            success: false,
            message: "No se puede modificar una membresía de propietario mediante una invitación.",
          },
          { status: 409 }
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
    console.error("[POST ACCEPT INVITATION]", error);

    const message =
      error instanceof Error ? error.message : "";

    const errors: Record<string, { status: number; message: string }> = {
      INVALID_USER_ID: {
        status: 400,
        message: "El usuario no es válido.",
      },
      INVALID_INVITATION_TOKEN: {
        status: 400,
        message: "El token de invitación no es válido.",
      },
      USER_NOT_FOUND_OR_INACTIVE: {
        status: 401,
        message: "El usuario no existe o está inactivo.",
      },
    };

    const response = errors[message];

    return NextResponse.json(
      {
        success: false,
        message: response?.message ?? "Error al aceptar la invitación.",
      },
      { status: response?.status ?? 500 }
    );
  }
}
