import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/get-current-user";
import { getActiveWorkspace } from "@/lib/auth/get-active-workspace";
import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";

import {
  createCardRefund,
  TransactionServiceError,
} from "@/modules/transactions/transaction.service";

interface RouteContext {
  params: Promise<{
    transactionId: string;
  }>;
}

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;

function isObjectId(value: unknown): value is string {
  return typeof value === "string" && OBJECT_ID_REGEX.test(value);
}

function isValidDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    !Number.isNaN(new Date(value).getTime())
  );
}

// POST: crear un reembolso pendiente asociado a la compra original.
export async function POST(request: Request, { params }: RouteContext) {
  try {
    const user = await getCurrentUser();

    if (!user) {
      return NextResponse.json(
        { success: false, message: "Debes iniciar sesión." },
        { status: 401 }
      );
    }

    const active = await getActiveWorkspace();

    if (!active) {
      return NextResponse.json(
        { success: false, message: "No tienes un workspace activo." },
        { status: 404 }
      );
    }

    const workspaceId = active.workspace._id.toString();

    const access = await requireWorkspacePermission({
      workspaceId,
      permission: "transactions:create",
    });

    if (!access.authorized) {
      return NextResponse.json(
        {
          success: false,
          message: "No tienes permiso para crear reembolsos.",
        },
        {
          status: access.reason === "UNAUTHORIZED" ? 401 : 403,
        }
      );
    }

    const { transactionId } = await params;

    if (!isObjectId(transactionId)) {
      return NextResponse.json(
        {
          success: false,
          message: "El identificador de la compra no es válido.",
        },
        { status: 400 }
      );
    }

    const body: unknown = await request.json().catch(() => null);

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, message: "El cuerpo de la petición no es válido." },
        { status: 400 }
      );
    }

    const data = body as Record<string, unknown>;

    const allowedFields = [
      "description",
      "amountMinor",
      "date",
      "categoryId",
      "splits",
      "notes",
      "idempotencyKey",
    ];

    const unknownFields = Object.keys(data).filter(
      (field) => !allowedFields.includes(field)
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

    if (
      typeof data.description !== "string" ||
      data.description.trim().length < 2 ||
      data.description.trim().length > 150
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "La descripción debe tener entre 2 y 150 caracteres.",
        },
        { status: 400 }
      );
    }

    if (
      data.amountMinor !== undefined &&
      (typeof data.amountMinor !== "number" ||
        !Number.isSafeInteger(data.amountMinor) ||
        data.amountMinor <= 0)
    ) {
      return NextResponse.json(
        { success: false, message: "El importe del reembolso no es válido." },
        { status: 400 }
      );
    }

    if (data.date !== undefined && !isValidDate(data.date)) {
      return NextResponse.json(
        { success: false, message: "La fecha del reembolso no es válida." },
        { status: 400 }
      );
    }

    if (
      data.categoryId !== undefined &&
      data.categoryId !== null &&
      !isObjectId(data.categoryId)
    ) {
      return NextResponse.json(
        { success: false, message: "La categoría no es válida." },
        { status: 400 }
      );
    }

    if (
      data.splits !== undefined &&
      (!Array.isArray(data.splits) ||
        data.splits.some(
          (split: unknown) =>
            !split ||
            typeof split !== "object" ||
            Array.isArray(split) ||
            !isObjectId((split as Record<string, unknown>).categoryId) ||
            typeof (split as Record<string, unknown>).amountMinor !== "number" ||
            !Number.isSafeInteger(
              (split as Record<string, unknown>).amountMinor
            ) ||
            ((split as Record<string, unknown>).amountMinor as number) <= 0 ||
            Object.keys(split).some(
              (field) => !["categoryId", "amountMinor"].includes(field)
            )
        ))
    ) {
      return NextResponse.json(
        { success: false, message: "Las divisiones por categoría no son válidas." },
        { status: 400 }
      );
    }

    if (
      data.notes !== undefined &&
      data.notes !== null &&
      typeof data.notes !== "string"
    ) {
      return NextResponse.json(
        { success: false, message: "Las notas no son válidas." },
        { status: 400 }
      );
    }

    if (
      data.idempotencyKey !== undefined &&
      (typeof data.idempotencyKey !== "string" ||
        data.idempotencyKey.trim().length === 0 ||
        data.idempotencyKey.trim().length > 128)
    ) {
      return NextResponse.json(
        { success: false, message: "La clave de idempotencia no es válida." },
        { status: 400 }
      );
    }

    const result = await createCardRefund({
      workspaceId,
      userId: user._id.toString(),
      originalTransactionId: transactionId,
      description: data.description,
      amountMinor: data.amountMinor as number | undefined,
      date: typeof data.date === "string" ? new Date(data.date) : undefined,
      categoryId: data.categoryId as string | null | undefined,
      splits: data.splits as
        | { categoryId: string; amountMinor: number }[]
        | undefined,
      notes: data.notes as string | null | undefined,
      idempotencyKey: data.idempotencyKey as string | undefined,
    });

    return NextResponse.json(
      {
        success: true,
        message: result.duplicate
          ? "El reembolso ya había sido registrado."
          : "Reembolso registrado correctamente.",
        data: {
          ...result.transaction,
          id: result.transaction._id.toString(),
        },
        duplicate: result.duplicate,
      },
      { status: result.duplicate ? 200 : 201 }
    );
  } catch (error) {
    if (error instanceof TransactionServiceError) {
      return NextResponse.json(
        { success: false, message: error.message },
        { status: error.status }
      );
    }

    console.error(
      "[POST /api/v1/transactions/[transactionId]/refunds]",
      error
    );

    return NextResponse.json(
      { success: false, message: "Error al registrar el reembolso." },
      { status: 500 }
    );
  }
}
