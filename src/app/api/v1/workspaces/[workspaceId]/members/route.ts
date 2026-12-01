
import { NextResponse } from "next/server";

import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";

import { getWorkspaceMembersPaginated } from "@/modules/workspaces/membership.service";

interface RouteContext {
  params: Promise<{
    workspaceId: string;
  }>;
}

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

export async function GET(
  request: Request,
  { params }: RouteContext
) {
  try {
    const { workspaceId } = await params;

    const access = await requireWorkspacePermission({
      workspaceId,
      permission: "members:read",
    });

    if (!access.authorized) {
      return NextResponse.json(
        {
          success: false,
          message: "No tienes permiso para consultar los miembros.",
        },
        {
          status:
            access.reason === "UNAUTHORIZED" ? 401 : 403,
        }
      );
    }

    const { searchParams } = new URL(request.url);

    const requestedPage = Number(
      searchParams.get("page") ?? DEFAULT_PAGE
    );

    const requestedLimit = Number(
      searchParams.get("limit") ?? DEFAULT_LIMIT
    );

    if (
      !Number.isInteger(requestedPage) ||
      requestedPage < 1 ||
      !Number.isInteger(requestedLimit) ||
      requestedLimit < 1
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Los parámetros de paginación no son válidos.",
        },
        { status: 400 }
      );
    }

    const page = requestedPage;
    const limit = Math.min(requestedLimit, MAX_LIMIT);

    const result = await getWorkspaceMembersPaginated({
      workspaceId,
      requesterId: access.user._id.toString(),
      page,
      limit,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error(
      "[GET /api/v1/workspaces/:workspaceId/members]",
      error
    );

    const errorCode =
      error instanceof Error ? error.message : "";

    const errors: Record<
      string,
      { message: string; status: number }
    > = {
      INVALID_WORKSPACE_ID: {
        message: "El ID del workspace no es válido.",
        status: 400,
      },
      INVALID_REQUESTER_ID: {
        message: "El ID del usuario no es válido.",
        status: 400,
      },
      INVALID_PAGINATION: {
        message: "Los parámetros de paginación no son válidos.",
        status: 400,
      },
      WORKSPACE_NOT_FOUND: {
        message: "No se encontró el workspace.",
        status: 404,
      },
      WORKSPACE_ACCESS_DENIED: {
        message: "No tienes acceso a este workspace.",
        status: 403,
      },
    };

    const knownError = errors[errorCode];

    return NextResponse.json(
      {
        success: false,
        message:
          knownError?.message ??
          "Error al consultar los miembros del workspace.",
      },
      { status: knownError?.status ?? 500 }
    );
  }
}
