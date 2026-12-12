import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/get-current-user";
import { getActiveWorkspace } from "@/lib/auth/get-active-workspace";
import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";
import { registerLoanPayment } from "@/modules/loans/loan-payment.service";
import { LoanPaymentServiceError } from "@/modules/loans/loan-payment.errors";

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;

type RouteContext = {
  params: Promise<{ loanId: string }>;
};

type AllocationType = "installment" | "principal_prepayment" | "manual";

type PaymentAllocationBody = {
  allocationType: AllocationType;
  scheduleId?: string | null;
  principalMinor: number;
  interestMinor: number;
  otherChargesMinor: number;
  interestCategoryId?: string | null;
  otherChargesCategoryId?: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isObjectId(value: unknown): value is string {
  return typeof value === "string" && OBJECT_ID_REGEX.test(value);
}

function isNullableObjectId(value: unknown): boolean {
  return value === undefined || value === null || isObjectId(value);
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    isRecord(error) &&
    error.code === 11000
  );
}

function serializeDocument(value: unknown) {
  // Convierte documentos Mongoose/ObjectId/Date a valores JSON serializables.
  return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}

function validateAllocation(
  value: unknown,
  index: number
): { valid: true; allocation: PaymentAllocationBody } | {
  valid: false;
  message: string;
} {
  if (!isRecord(value)) {
    return {
      valid: false,
      message: `La asignación ${index + 1} no es válida.`,
    };
  }

  const allowedFields = [
    "allocationType",
    "scheduleId",
    "principalMinor",
    "interestMinor",
    "otherChargesMinor",
    "interestCategoryId",
    "otherChargesCategoryId",
  ];

  const unknownFields = Object.keys(value).filter(
    (field) => !allowedFields.includes(field)
  );

  if (unknownFields.length > 0) {
    return {
      valid: false,
      message: `La asignación ${index + 1} contiene campos no permitidos.`,
    };
  }

  if (
    value.allocationType !== "installment" &&
    value.allocationType !== "principal_prepayment" &&
    value.allocationType !== "manual"
  ) {
    return {
      valid: false,
      message: `El tipo de asignación ${index + 1} no es válido.`,
    };
  }

  if (
    !isNonNegativeSafeInteger(value.principalMinor) ||
    !isNonNegativeSafeInteger(value.interestMinor) ||
    !isNonNegativeSafeInteger(value.otherChargesMinor)
  ) {
    return {
      valid: false,
      message: `Los importes de la asignación ${index + 1} deben ser enteros no negativos.`,
    };
  }

  if (
    value.allocationType === "manual" &&
    value.scheduleId !== undefined &&
    value.scheduleId !== null
  ) {
    return {
      valid: false,
      message: `La asignación manual ${index + 1} no debe incluir un cronograma.`,
    };
  }

  if (
    !isNullableObjectId(value.scheduleId) ||
    !isNullableObjectId(value.interestCategoryId) ||
    !isNullableObjectId(value.otherChargesCategoryId)
  ) {
    return {
      valid: false,
      message: `Los identificadores de la asignación ${index + 1} no son válidos.`,
    };
  }

  const allocation: PaymentAllocationBody = {
    allocationType: value.allocationType,
    principalMinor: value.principalMinor,
    interestMinor: value.interestMinor,
    otherChargesMinor: value.otherChargesMinor,
  };

  if (value.scheduleId !== undefined) {
    allocation.scheduleId = value.scheduleId as string | null;
  }
  if (value.interestCategoryId !== undefined) {
    allocation.interestCategoryId = value.interestCategoryId as string | null;
  }
  if (value.otherChargesCategoryId !== undefined) {
    allocation.otherChargesCategoryId =
      value.otherChargesCategoryId as string | null;
  }

  return { valid: true, allocation };
}

export async function POST(request: Request, context: RouteContext) {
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
      permission: "loans:update",
    });

    if (!access.authorized) {
      return NextResponse.json(
        {
          success: false,
          message: "No tienes permiso para registrar pagos de préstamos.",
        },
        {
          status: access.reason === "UNAUTHORIZED" ? 401 : 403,
        }
      );
    }

    const { loanId } = await context.params;

    if (!OBJECT_ID_REGEX.test(loanId)) {
      return NextResponse.json(
        { success: false, message: "El identificador del préstamo no es válido." },
        { status: 400 }
      );
    }

    const body: unknown = await request.json().catch(() => null);

    if (!isRecord(body)) {
      return NextResponse.json(
        { success: false, message: "El cuerpo de la petición no es válido." },
        { status: 400 }
      );
    }

    const allowedFields = [
      "paymentAccountId",
      "paymentDate",
      "allocations",
      "notes",
      "idempotencyKey",
    ];

    const unknownFields = Object.keys(body).filter(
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

    if (!isObjectId(body.paymentAccountId)) {
      return NextResponse.json(
        { success: false, message: "La cuenta de pago no es válida." },
        { status: 400 }
      );
    }

    if (
      typeof body.paymentDate !== "string" ||
      body.paymentDate.trim().length === 0 ||
      Number.isNaN(new Date(body.paymentDate).getTime())
    ) {
      return NextResponse.json(
        { success: false, message: "La fecha del pago no es válida." },
        { status: 400 }
      );
    }

    if (!Array.isArray(body.allocations) || body.allocations.length === 0) {
      return NextResponse.json(
        { success: false, message: "Debes indicar al menos una asignación." },
        { status: 400 }
      );
    }

    const allocations: PaymentAllocationBody[] = [];

    for (const [index, rawAllocation] of body.allocations.entries()) {
      const parsed = validateAllocation(rawAllocation, index);

      if (!parsed.valid) {
        return NextResponse.json(
          { success: false, message: parsed.message },
          { status: 400 }
        );
      }

      allocations.push(parsed.allocation);
    }

    if (
      body.notes !== undefined &&
      body.notes !== null &&
      (typeof body.notes !== "string" || body.notes.length > 1000)
    ) {
      return NextResponse.json(
        { success: false, message: "Las notas no son válidas." },
        { status: 400 }
      );
    }

    const headerIdempotencyKey = request.headers.get("Idempotency-Key");
    const bodyIdempotencyKey = body.idempotencyKey;

    if (
      bodyIdempotencyKey !== undefined &&
      typeof bodyIdempotencyKey !== "string"
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "La clave de idempotencia no es válida.",
        },
        { status: 400 }
      );
    }

    const normalizedHeaderKey = headerIdempotencyKey?.trim();
    const normalizedBodyKey =
      typeof bodyIdempotencyKey === "string"
        ? bodyIdempotencyKey.trim()
        : undefined;

    // Si se envían ambas claves, deben coincidir.
    if (
      normalizedHeaderKey !== undefined &&
      normalizedBodyKey !== undefined &&
      normalizedHeaderKey !== normalizedBodyKey
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "La clave de idempotencia del encabezado y del cuerpo no coincide.",
        },
        { status: 400 }
      );
    }

    const idempotencyKey = normalizedHeaderKey ?? normalizedBodyKey;

    // La clave ahora es obligatoria.
    if (
      !idempotencyKey ||
      idempotencyKey.length === 0 ||
      idempotencyKey.length > 128
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Debes proporcionar una clave de idempotencia válida.",
        },
        { status: 400 }
      );
    }

    const result = await registerLoanPayment({
      workspaceId,
      userId: user._id.toString(),
      loanId,
      paymentAccountId: body.paymentAccountId,
      paymentDate: new Date(body.paymentDate),
      allocations,
      notes: body.notes as string | null | undefined,
      idempotencyKey: idempotencyKey?.trim() || null,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Pago del préstamo registrado correctamente.",
        data: {
          transaction: serializeDocument(result.transaction),
          payment: serializeDocument(result.payment),
          loan: serializeDocument(result.loan),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof LoanPaymentServiceError) {
      return NextResponse.json(
        {
          success: false,
          message: error.message,
          code: error.code,
        },
        { status: error.statusCode }
      );
    }

    if (isDuplicateKeyError(error)) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Ya existe una operación con esta clave de idempotencia. Reintenta la solicitud para recuperar el resultado registrado.",
          code: "IDEMPOTENCY_CONFLICT",
        },
        { status: 409 }
      );
    }

    console.error("[POST /api/v1/loans/[loanId]/payments]", error);

    return NextResponse.json(
      {
        success: false,
        message: "Error al registrar el pago del préstamo.",
      },
      { status: 500 }
    );
  }
}
