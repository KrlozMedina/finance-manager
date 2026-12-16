import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/get-current-user";
import { getActiveWorkspace } from "@/lib/auth/get-active-workspace";
import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";

import {
  createLoan,
  LoanServiceError,
  type CreateLoanInput,
} from "@/modules/loans/loan.service";

class LoanRequestValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LoanRequestValidationError";
  }
}

const ALLOWED_FIELDS = [
  "type",
  "origin",
  "name",
  "counterparty",
  "accountId",
  "disbursementAccountId",
  "principalMinor",
  "otherChargesMinor",
  "currency",
  "interestRate",
  "amortizationMethod",
  "paymentFrequency",
  "installmentCount",
  "firstPaymentDate",
  "principalPaymentsMinor",
  "startDate",
  "dueDate",
  "notes",
] as const;

type RequestData = Record<string, unknown>;

function parseDate(value: unknown, field: string): Date | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value !== "string") {
    throw new LoanRequestValidationError(`${field} debe ser una fecha válida.`);
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw new LoanRequestValidationError(`${field} debe ser una fecha válida.`);
  }

  return date;
}

function serializeDocument(value: unknown): unknown {
  if (value === null || value === undefined) return value;

  if (Array.isArray(value)) {
    return value.map(serializeDocument);
  }

  if (typeof value !== "object") return value;

  const document = value as Record<string, unknown>;
  const plain =
    typeof document.toObject === "function"
      ? (document.toObject as () => Record<string, unknown>)()
      : document;

  const serialized: Record<string, unknown> = { ...plain };

  if (serialized._id && typeof serialized._id === "object") {
    serialized.id = String(serialized._id);
  } else if (serialized._id) {
    serialized.id = String(serialized._id);
  }

  for (const field of [
    "workspaceId",
    "accountId",
    "disbursementAccountId",
    "loanId",
    "createdBy",
  ]) {
    const fieldValue = serialized[field];

    if (fieldValue !== null && fieldValue !== undefined) {
      serialized[field] = String(fieldValue);
    }
  }

  return serialized;
}

function validationError(message: string, status = 400) {
  return NextResponse.json(
    { success: false, message },
    { status }
  );
}

// POST: crear un préstamo y su cronograma.
export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();

    if (!user) {
      return validationError("Debes iniciar sesión.", 401);
    }

    const active = await getActiveWorkspace();

    if (!active) {
      return validationError("No tienes un workspace activo.", 404);
    }

    const workspaceId = active.workspace._id.toString();

    const access = await requireWorkspacePermission({
      workspaceId,
      permission: "loans:create",
    });

    if (!access.authorized) {
      return validationError(
        "No tienes permiso para crear préstamos.",
        access.reason === "UNAUTHORIZED" ? 401 : 403
      );
    }

    const body: unknown = await request.json().catch(() => null);

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {
      return validationError("El cuerpo de la petición no es válido.");
    }

    const data = body as RequestData;

    const unknownFields = Object.keys(data).filter(
      (field) => !ALLOWED_FIELDS.includes(
        field as (typeof ALLOWED_FIELDS)[number]
      )
    );

    if (unknownFields.length > 0) {
      return validationError(
        `Campos no permitidos: ${unknownFields.join(", ")}`
      );
    }

    const requiredStringFields = [
      "type",
      "origin",
      "name",
      "counterparty",
      "accountId",
      "currency",
      "interestRate",
      "amortizationMethod",
      "paymentFrequency",
      "startDate",
    ] as const;

    for (const field of requiredStringFields) {
      if (typeof data[field] !== "string" || !data[field].trim()) {
        return validationError(`El campo ${field} es obligatorio.`);
      }
    }

    if (data.type !== "payable" && data.type !== "receivable") {
      return validationError("El tipo de préstamo no es válido.");
    }

    if (
      data.origin !== "new_disbursement" &&
      data.origin !== "existing_balance"
    ) {
      return validationError("El origen del préstamo no es válido.");
    }

    if (
      data.amortizationMethod !== "french" &&
      data.amortizationMethod !== "variable_principal"
    ) {
      return validationError("El método de amortización no es válido.");
    }

    if (
      !["weekly", "biweekly", "monthly", "quarterly"].includes(
        data.paymentFrequency as string
      )
    ) {
      return validationError("La frecuencia de pago no es válida.");
    }

    if (
      typeof data.name !== "string" ||
      data.name.trim().length < 2 ||
      data.name.trim().length > 120
    ) {
      return validationError(
        "El nombre del préstamo debe tener entre 2 y 120 caracteres."
      );
    }

    if (
      typeof data.counterparty !== "string" ||
      data.counterparty.trim().length < 1 ||
      data.counterparty.trim().length > 120
    ) {
      return validationError("La contraparte del préstamo no es válida.");
    }

    if (
      typeof data.accountId !== "string" ||
      !/^[a-f\d]{24}$/i.test(data.accountId)
    ) {
      return validationError("El identificador de la cuenta no es válido.");
    }

    if (
      typeof data.principalMinor !== "number" ||
      !Number.isSafeInteger(data.principalMinor) ||
      data.principalMinor <= 0
    ) {
      return validationError(
        "El capital debe ser un entero seguro mayor que cero."
      );
    }

    const otherChargesMinor = data.otherChargesMinor ?? 0;

    if (
      typeof otherChargesMinor !== "number" ||
      !Number.isSafeInteger(otherChargesMinor) ||
      otherChargesMinor < 0
    ) {
      return validationError(
        "Los otros cargos por cuota deben ser un entero seguro igual o mayor que cero."
      );
    }

    if (
      typeof data.currency !== "string" ||
      !/^[A-Za-z]{3}$/.test(data.currency)
    ) {
      return validationError("El código de moneda no es válido.");
    }

    if (
      typeof data.interestRate !== "string" ||
      !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(data.interestRate) ||
      !Number.isFinite(Number(data.interestRate)) ||
      Number(data.interestRate) >= 1000
    ) {
      return validationError("La tasa E.A. no es válida.");
    }

    let disbursementAccountId: string | null = null;

    if (
      data.disbursementAccountId !== undefined &&
      data.disbursementAccountId !== null &&
      data.disbursementAccountId !== ""
    ) {
      if (
        typeof data.disbursementAccountId !== "string" ||
        !/^[a-f\d]{24}$/i.test(data.disbursementAccountId)
      ) {
        return validationError(
          "El identificador de la cuenta de desembolso no es válido."
        );
      }

      disbursementAccountId = data.disbursementAccountId;
    }

    if (
      data.installmentCount !== undefined &&
      data.installmentCount !== null &&
      (
        typeof data.installmentCount !== "number" ||
        !Number.isSafeInteger(data.installmentCount) ||
        data.installmentCount <= 0
      )
    ) {
      return validationError(
        "El número de cuotas debe ser un entero positivo."
      );
    }

    let principalPaymentsMinor: number[] | undefined;

    if (data.principalPaymentsMinor !== undefined) {
      if (
        !Array.isArray(data.principalPaymentsMinor) ||
        data.principalPaymentsMinor.some(
          (amount) =>
            typeof amount !== "number" ||
            !Number.isSafeInteger(amount) ||
            amount <= 0
        )
      ) {
        return validationError(
          "Los abonos de capital deben ser importes enteros positivos."
        );
      }

      principalPaymentsMinor = data.principalPaymentsMinor as number[];
    }

    if (
      data.notes !== undefined &&
      data.notes !== null &&
      (
        typeof data.notes !== "string" ||
        data.notes.trim().length > 1000
      )
    ) {
      return validationError(
        "Las notas deben ser texto de máximo 1000 caracteres."
      );
    }

    const startDate = parseDate(data.startDate, "La fecha de inicio");
    const firstPaymentDate = parseDate(
      data.firstPaymentDate,
      "La fecha de la primera cuota"
    );
    const dueDate = parseDate(data.dueDate, "La fecha de vencimiento");

    if (!startDate) {
      return validationError("La fecha de inicio es obligatoria.");
    }

    const input: CreateLoanInput = {
      workspaceId,
      userId: user._id.toString(),
      type: data.type,
      origin: data.origin,
      name: data.name.trim(),
      counterparty: data.counterparty.trim(),
      accountId: data.accountId,
      disbursementAccountId,
      principalMinor: data.principalMinor,
      otherChargesMinor,
      currency: data.currency.toUpperCase(),
      interestRate: data.interestRate,
      amortizationMethod: data.amortizationMethod,
      paymentFrequency: data.paymentFrequency as CreateLoanInput["paymentFrequency"],
      installmentCount:
        data.installmentCount === undefined
          ? null
          : data.installmentCount as number | null,
      firstPaymentDate,
      principalPaymentsMinor,
      startDate,
      dueDate,
      notes:
        typeof data.notes === "string"
          ? data.notes.trim() || null
          : null,
    };

    const result = await createLoan(input);

    return NextResponse.json(
      {
        success: true,
        message: "Préstamo creado correctamente.",
        data: {
          loan: serializeDocument(result.loan),
          schedules: serializeDocument(result.schedules),
          transaction: serializeDocument(result.transaction),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof LoanRequestValidationError) {
      return NextResponse.json(
        {
          success: false,
          message: error.message,
        },
        { status: 400 }
      );
    }

    if (error instanceof LoanServiceError) {
      if (error.statusCode >= 500) {
        console.error("[POST /api/v1/loans]", error);
      }

      return NextResponse.json(
        {
          success: false,
          message: error.message,
        },
        { status: error.statusCode }
      );
    }

    console.error("[POST /api/v1/loans]", error);

    return NextResponse.json(
      {
        success: false,
        message: "Error interno al crear el préstamo.",
      },
      { status: 500 }
    );
  }
}
