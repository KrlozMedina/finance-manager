
import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/get-current-user";

import {
  createSharedWorkspace,
  getUserWorkspaces,
} from "@/modules/workspaces/workspace.service";

export async function GET() {
  try {
    const user = await getCurrentUser();

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          message: "Debes iniciar sesión para consultar tus workspaces.",
        },
        { status: 401 }
      );
    }

    const workspaces = await getUserWorkspaces(
      user._id.toString()
    );

    return NextResponse.json({
      success: true,
      data: workspaces,
    });
  } catch (error) {
    console.error("[GET /api/v1/workspaces]", error);

    return NextResponse.json(
      {
        success: false,
        message: "Error al consultar los workspaces.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          message: "Debes iniciar sesión para crear un workspace.",
        },
        { status: 401 }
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

    const { name, defaultCurrency } = body as {
      name?: unknown;
      defaultCurrency?: unknown;
    };

    if (typeof name !== "string") {
      return NextResponse.json(
        {
          success: false,
          message: "El nombre del workspace es obligatorio.",
        },
        { status: 400 }
      );
    }

    if (
      defaultCurrency !== undefined &&
      typeof defaultCurrency !== "string"
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "La moneda debe ser un código válido de tres letras.",
        },
        { status: 400 }
      );
    }

    const workspace = await createSharedWorkspace({
      name,
      userId: user._id.toString(),
      defaultCurrency: defaultCurrency as string | undefined,
    });

    if (!workspace) {
      throw new Error("WORKSPACE_CREATION_FAILED");
    }

    return NextResponse.json(
      {
        success: true,
        message: "Workspace compartido creado correctamente.",
        data: {
          id: workspace._id.toString(),
          name: workspace.name,
          type: workspace.type,
          defaultCurrency: workspace.defaultCurrency,
          settings: workspace.settings,
          role: "OWNER",
          createdAt: workspace.createdAt,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/v1/workspaces]", error);

    const errorCode =
      error instanceof Error ? error.message : "";

    const errors: Record<
      string,
      { message: string; status: number }
    > = {
      INVALID_USER_ID: {
        message: "El usuario no es válido.",
        status: 400,
      },
      INVALID_WORKSPACE_NAME: {
        message: "El nombre debe tener entre 2 y 100 caracteres.",
        status: 400,
      },
      INVALID_WORKSPACE_CURRENCY: {
        message: "La moneda debe ser un código válido de tres letras.",
        status: 400,
      },
      INVALID_WORKSPACE_TIMEZONE: {
        message: "La zona horaria no es válida.",
        status: 400,
      },
      WORKSPACE_CREATION_FAILED: {
        message: "No se pudo crear el workspace.",
        status: 500,
      },
    };

    const knownError = errors[errorCode];

    return NextResponse.json(
      {
        success: false,
        message:
          knownError?.message ??
          "Error al crear el workspace compartido.",
      },
      { status: knownError?.status ?? 500 }
    );
  }
}
