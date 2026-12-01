
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { Types } from "mongoose";

import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";

import {
  deleteWorkspace,
  updateWorkspace,
} from "@/modules/workspaces/workspace.service";

interface RouteContext {
  params: Promise<{
    workspaceId: string;
  }>;
}

const WORKSPACE_FIELDS = [
  "name",
  "defaultCurrency",
  "settings",
] as const;

const SETTINGS_FIELDS = [
  "timezone",
  "allowMemberInvites",
] as const;

function getErrorCode(error: unknown): string {
  return error instanceof Error ? error.message : "";
}

function isValidWorkspaceId(id: string): boolean {
  return Types.ObjectId.isValid(id);
}

function invalidWorkspaceIdResponse() {
  return NextResponse.json(
    {
      success: false,
      message: "El ID del workspace no es válido.",
    },
    { status: 400 }
  );
}

export async function GET(
  _request: Request,
  { params }: RouteContext
) {
  try {
    const { workspaceId } = await params;

    if (!isValidWorkspaceId(workspaceId)) {
      return invalidWorkspaceIdResponse();
    }

    const access = await requireWorkspacePermission({
      workspaceId,
      permission: "workspace:read",
    });

    if (!access.authorized) {
      return NextResponse.json(
        {
          success: false,
          message:
            access.reason === "UNAUTHORIZED"
              ? "No tienes acceso a este workspace."
              : "No tienes permisos para consultar este workspace.",
        },
        {
          status: access.reason === "UNAUTHORIZED" ? 401 : 403,
        }
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        id: access.workspace._id.toString(),
        name: access.workspace.name,
        type: access.workspace.type,
        defaultCurrency: access.workspace.defaultCurrency,
        settings: access.workspace.settings,
        role: access.membership.role,
      },
    });
  } catch (error) {
    console.error("[WORKSPACE GET]", error);

    const errorCode = getErrorCode(error);

    const errors: Record<
      string,
      { message: string; status: number }
    > = {
      INVALID_WORKSPACE_ID: {
        message: "El ID del workspace no es válido.",
        status: 400,
      },
      INVALID_USER_ID: {
        message: "El ID del usuario no es válido.",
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
          "Error al consultar el workspace.",
      },
      { status: knownError?.status ?? 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  { params }: RouteContext
) {
  try {
    const { workspaceId } = await params;

    if (!isValidWorkspaceId(workspaceId)) {
      return invalidWorkspaceIdResponse();
    }

    const access = await requireWorkspacePermission({
      workspaceId,
      permission: "workspace:update",
    });

    if (!access.authorized) {
      return NextResponse.json(
        {
          success: false,
          message:
            access.reason === "UNAUTHORIZED"
              ? "No tienes acceso a este workspace."
              : "No tienes permisos para modificar este workspace.",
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

    const data = body as Record<string, unknown>;

    const unknownFields = Object.keys(data).filter(
      (field) =>
        !WORKSPACE_FIELDS.includes(
          field as (typeof WORKSPACE_FIELDS)[number]
        )
    );

    if (unknownFields.length > 0) {
      return NextResponse.json(
        {
          success: false,
          message: `Campos no permitidos: ${unknownFields.join(", ")}`,
        },
        { status: 400 }
      );
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json(
        {
          success: false,
          message: "Debes proporcionar al menos un campo para actualizar.",
        },
        { status: 400 }
      );
    }

    let name: string | undefined;
    let defaultCurrency: string | undefined;

    if (data.name !== undefined) {
      if (
        typeof data.name !== "string" ||
        data.name.trim().length < 2 ||
        data.name.trim().length > 100
      ) {
        return NextResponse.json(
          {
            success: false,
            message: "El nombre debe tener entre 2 y 100 caracteres.",
          },
          { status: 400 }
        );
      }

      name = data.name.trim();
    }

    if (data.defaultCurrency !== undefined) {
      if (
        typeof data.defaultCurrency !== "string" ||
        !/^[A-Za-z]{3}$/.test(data.defaultCurrency)
      ) {
        return NextResponse.json(
          {
            success: false,
            message: "La moneda debe tener un código de tres letras.",
          },
          { status: 400 }
        );
      }

      defaultCurrency = data.defaultCurrency.toUpperCase();
    }

    let settings:
      | {
          timezone?: string;
          allowMemberInvites?: boolean;
        }
      | undefined;

    if (data.settings !== undefined) {
      if (
        typeof data.settings !== "object" ||
        data.settings === null ||
        Array.isArray(data.settings)
      ) {
        return NextResponse.json(
          {
            success: false,
            message: "La configuración no es válida.",
          },
          { status: 400 }
        );
      }

      const settingsData = data.settings as Record<string, unknown>;

      const unknownSettings = Object.keys(settingsData).filter(
        (field) =>
          !SETTINGS_FIELDS.includes(
            field as (typeof SETTINGS_FIELDS)[number]
          )
      );

      if (unknownSettings.length > 0) {
        return NextResponse.json(
          {
            success: false,
            message: `Configuraciones no permitidas: ${unknownSettings.join(", ")}`,
          },
          { status: 400 }
        );
      }

      if (Object.keys(settingsData).length === 0) {
        return NextResponse.json(
          {
            success: false,
            message: "Debes proporcionar una configuración para actualizar.",
          },
          { status: 400 }
        );
      }

      settings = {};

      if (settingsData.timezone !== undefined) {
        if (
          typeof settingsData.timezone !== "string" ||
          settingsData.timezone.trim().length === 0
        ) {
          return NextResponse.json(
            {
              success: false,
              message: "La zona horaria no es válida.",
            },
            { status: 400 }
          );
        }

        settings.timezone = settingsData.timezone.trim();
      }

      if (settingsData.allowMemberInvites !== undefined) {
        if (typeof settingsData.allowMemberInvites !== "boolean") {
          return NextResponse.json(
            {
              success: false,
              message: "allowMemberInvites debe ser booleano.",
            },
            { status: 400 }
          );
        }

        settings.allowMemberInvites =
          settingsData.allowMemberInvites;
      }
    }

    const workspace = await updateWorkspace(
      workspaceId,
      access.user._id.toString(),
      {
        name,
        defaultCurrency,
        settings,
      }
    );

    return NextResponse.json({
      success: true,
      message: "Workspace actualizado correctamente.",
      data: {
        id: workspace._id.toString(),
        name: workspace.name,
        defaultCurrency: workspace.defaultCurrency,
        settings: workspace.settings,
      },
    });
  } catch (error) {
    console.error("[WORKSPACE PATCH]", error);

    const errorCode = getErrorCode(error);

    const errors: Record<
      string,
      { message: string; status: number }
    > = {
      INVALID_WORKSPACE_ID: {
        message: "El ID del workspace no es válido.",
        status: 400,
      },
      INVALID_USER_ID: {
        message: "El ID del usuario no es válido.",
        status: 400,
      },
      INVALID_WORKSPACE_NAME: {
        message: "El nombre debe tener entre 2 y 100 caracteres.",
        status: 400,
      },
      INVALID_WORKSPACE_CURRENCY: {
        message: "La moneda debe tener un código válido de tres letras.",
        status: 400,
      },
      INVALID_WORKSPACE_TIMEZONE: {
        message: "La zona horaria indicada no existe.",
        status: 400,
      },
      EMPTY_WORKSPACE_UPDATE: {
        message: "No se proporcionaron campos para actualizar.",
        status: 400,
      },
      WORKSPACE_UPDATE_FORBIDDEN: {
        message: "No tienes permisos para modificar este workspace.",
        status: 403,
      },
      WORKSPACE_NOT_FOUND: {
        message: "No se encontró el workspace.",
        status: 404,
      },
    };

    const knownError = errors[errorCode];

    return NextResponse.json(
      {
        success: false,
        message:
          knownError?.message ??
          "Error al actualizar el workspace.",
      },
      { status: knownError?.status ?? 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  { params }: RouteContext
) {
  try {
    const { workspaceId } = await params;

    if (!isValidWorkspaceId(workspaceId)) {
      return invalidWorkspaceIdResponse();
    }

    const access = await requireWorkspacePermission({
      workspaceId,
      permission: "workspace:delete",
    });

    if (!access.authorized) {
      return NextResponse.json(
        {
          success: false,
          message:
            access.reason === "UNAUTHORIZED"
              ? "No tienes acceso a este workspace."
              : "No tienes permisos para eliminar este workspace.",
        },
        {
          status: access.reason === "UNAUTHORIZED" ? 401 : 403,
        }
      );
    }

    if (access.workspace.type === "personal") {
      return NextResponse.json(
        {
          success: false,
          message: "No se permite eliminar un workspace personal.",
        },
        { status: 409 }
      );
    }

    const result = await deleteWorkspace(
      workspaceId,
      access.user._id.toString()
    );

    const cookieStore = await cookies();

    const activeWorkspaceId = cookieStore.get(
      "fm_active_workspace"
    )?.value;

    if (
      activeWorkspaceId === access.workspace._id.toString()
    ) {
      cookieStore.delete("fm_active_workspace");
    }

    return NextResponse.json({
      success: true,
      message: "Workspace eliminado correctamente.",
      data: result,
    });
  } catch (error) {
    console.error("[WORKSPACE DELETE]", error);

    const errorCode = getErrorCode(error);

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
      OWNER_NOT_FOUND: {
        message: "Solo el propietario actual puede eliminar el workspace.",
        status: 403,
      },
      WORKSPACE_NOT_FOUND: {
        message: "No se encontró el workspace.",
        status: 404,
      },
      PERSONAL_WORKSPACE_CANNOT_BE_DELETED: {
        message: "No se permite eliminar un workspace personal.",
        status: 409,
      },
      WORKSPACE_ALREADY_DELETED: {
        message: "El workspace ya fue eliminado.",
        status: 409,
      },
    };

    const knownError = errors[errorCode];

    return NextResponse.json(
      {
        success: false,
        message:
          knownError?.message ??
          "Error al eliminar el workspace.",
      },
      { status: knownError?.status ?? 500 }
    );
  }
}
