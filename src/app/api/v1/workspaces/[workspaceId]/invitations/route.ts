
import { NextResponse } from "next/server";

import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";

import {
  createInvitation,
  getWorkspaceInvitations,
} from "@/modules/workspaces/invitation.service";

import mongoose from "mongoose";

interface RouteContext {
  params: Promise<{
    workspaceId: string;
  }>;
}

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

const INVITATION_ROLES = [
  "ADMIN",
  "EDITOR",
  "VIEWER",
] as const;

type InvitationRole = (typeof INVITATION_ROLES)[number];

// POST: crear una invitación.
export async function POST(
  request: Request,
  { params }: RouteContext
) {
  try {
    const { workspaceId } = await params;

    const access = await requireWorkspacePermission({
      workspaceId,
      permission: "members:invite",
    });

    if (!access.authorized) {
      return NextResponse.json(
        {
          success: false,
          message: "No tienes permiso para invitar miembros.",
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

    const { email, role } = body as {
      email?: unknown;
      role?: unknown;
    };

    if (typeof email !== "string") {
      return NextResponse.json(
        {
          success: false,
          message: "Debes proporcionar un correo válido.",
        },
        { status: 400 }
      );
    }

    if (
      role !== undefined &&
      (
        typeof role !== "string" ||
        !INVITATION_ROLES.includes(role as InvitationRole)
      )
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "El rol seleccionado no es válido.",
        },
        { status: 400 }
      );
    }

    const result = await createInvitation({
      workspaceId,
      requesterId: access.user._id.toString(),
      email,
      role: role as InvitationRole | undefined,
    });

    const baseUrl =
      process.env.AUTH_URL ||
      process.env.NEXTAUTH_URL ||
      new URL(request.url).origin;

    const invitationUrl = new URL(
      `/invitations/accept?token=${encodeURIComponent(result.token)}`,
      baseUrl
    ).toString();

    return NextResponse.json(
      {
        success: true,
        message: "Invitación creada correctamente.",
        data: {
          ...result.invitation,
          invitationUrl,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST WORKSPACE INVITATIONS]", error);

    const errorCode =
      error instanceof Error ? error.message : "";

    if (error instanceof mongoose.Error.ValidationError) {
      return NextResponse.json(
        {
          success: false,
          message: "Los datos de la invitación no son válidos.",
        },
        { status: 400 }
      );
    }

    const errors: Record<
      string,
      { message: string; status: number }
    > = {
      INVALID_WORKSPACE_ID: {
        message: "El workspace no es válido.",
        status: 400,
      },
      INVALID_REQUESTER_ID: {
        message: "El usuario solicitante no es válido.",
        status: 400,
      },
      INVALID_INVITATION_EMAIL: {
        message: "El correo electrónico no es válido.",
        status: 400,
      },
      INVALID_INVITATION_ROLE: {
        message: "El rol seleccionado no es válido.",
        status: 400,
      },
      WORKSPACE_NOT_FOUND: {
        message: "El workspace no existe.",
        status: 404,
      },
      INVITATION_CREATE_FORBIDDEN: {
        message: "No tienes permiso para invitar miembros.",
        status: 403,
      },
      ONLY_OWNER_CAN_INVITE_ADMIN: {
        message: "Solo el propietario puede invitar administradores.",
        status: 403,
      },
      MEMBER_INVITATIONS_DISABLED: {
        message: "Las invitaciones están deshabilitadas para los administradores.",
        status: 403,
      },
      USER_ALREADY_WORKSPACE_MEMBER: {
        message: "Este usuario ya pertenece al workspace.",
        status: 409,
      },
      PENDING_INVITATION_ALREADY_EXISTS: {
        message: "Ya existe una invitación pendiente para este correo.",
        status: 409,
      },
    };

    const knownError = errors[errorCode];

    return NextResponse.json(
      {
        success: false,
        message:
          knownError?.message ??
          "Error interno al crear la invitación.",
      },
      { status: knownError?.status ?? 500 }
    );
  }
}

// GET: consultar invitaciones pendientes.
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
          message: "No tienes permiso para consultar invitaciones.",
        },
        {
          status: access.reason === "UNAUTHORIZED" ? 401 : 403,
        }
      );
    }

    const { searchParams } = new URL(request.url);

    const page = Number(
      searchParams.get("page") ?? DEFAULT_PAGE
    );

    const requestedLimit = Number(
      searchParams.get("limit") ?? DEFAULT_LIMIT
    );

    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isSafeInteger(requestedLimit) ||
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

    const limit = Math.min(requestedLimit, MAX_LIMIT);

    const result = await getWorkspaceInvitations(
      workspaceId,
      access.user._id.toString(),
      { page, limit }
    );

    return NextResponse.json({
      success: true,
      data: result.invitations,
      pagination: result.pagination,
    });
  } catch (error) {
    console.error("[GET WORKSPACE INVITATIONS]", error);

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
      INVALID_REQUESTER_ID: {
        message: "El usuario solicitante no es válido.",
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
      INVITATION_ACCESS_DENIED: {
        message: "No tienes acceso a las invitaciones de este workspace.",
        status: 403,
      },
    };

    const knownError = errors[errorCode];

    return NextResponse.json(
      {
        success: false,
        message:
          knownError?.message ??
          "Error al consultar las invitaciones.",
      },
      { status: knownError?.status ?? 500 }
    );
  }
}
