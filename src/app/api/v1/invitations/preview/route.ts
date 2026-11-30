
import { NextRequest, NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/get-current-user";
import { getInvitationPreview } from "@/modules/workspaces/invitation.service";

export async function GET(request: NextRequest) {
  try {
    const user = await getCurrentUser();

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          message: "Debes iniciar sesión para consultar esta invitación.",
        },
        { status: 401 }
      );
    }

    const token = request.nextUrl.searchParams.get("token");

    if (!token || !/^[a-f0-9]{64}$/i.test(token)) {
      return NextResponse.json(
        {
          success: false,
          message: "El token de invitación no es válido.",
        },
        { status: 400 }
      );
    }

    const result = await getInvitationPreview(
      token,
      user._id.toString()
    );

    switch (result.status) {
      case "available":
        return NextResponse.json({
          success: true,
          data: result.invitation,
        });

      case "expired":
        return NextResponse.json(
          {
            success: false,
            status: result.status,
            message: "Esta invitación ha expirado.",
          },
          { status: 410 }
        );

      case "revoked":
        return NextResponse.json(
          {
            success: false,
            status: result.status,
            message: "Esta invitación ha sido revocada por el administrador del workspace.",
          },
          { status: 410 }
        );

      case "accepted":
        return NextResponse.json(
          {
            success: false,
            status: result.status,
            message: "Esta invitación ya fue aceptada.",
          },
          { status: 409 }
        );

      case "declined":
        return NextResponse.json(
          {
            success: false,
            status: result.status,
            message: "Esta invitación ya fue rechazada.",
          },
          { status: 409 }
        );

      case "email_mismatch":
        return NextResponse.json(
          {
            success: false,
            status: result.status,
            message: "Tu correo electrónico no coincide con el destinatario de la invitación.",
          },
          { status: 403 }
        );

      case "workspace_unavailable":
        return NextResponse.json(
          {
            success: false,
            status: result.status,
            message: "El workspace al que corresponde esta invitación ya no está disponible.",
          },
          { status: 404 }
        );

      case "not_found":
      default:
        return NextResponse.json(
          {
            success: false,
            status: "not_found",
            message: "La invitación no existe o no está disponible.",
          },
          { status: 404 }
        );
    }
  } catch (error) {
    console.error("[GET /api/v1/invitations/preview]", error);

    const errorCode =
      error instanceof Error ? error.message : "";

    if (
      errorCode === "INVALID_USER_ID" ||
      errorCode === "INVALID_INVITATION_TOKEN"
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Los datos de la solicitud no son válidos.",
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
        { status: 401 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        message: "Error al consultar la invitación.",
      },
      { status: 500 }
    );
  }
}
