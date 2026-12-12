import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/get-current-user";
import { getActiveWorkspace } from "@/lib/auth/get-active-workspace";
import { requireWorkspacePermission } from "@/lib/auth/require-workspace-permission";
import { connectDB } from "@/lib/mongodb/connection";
import { TransactionModel } from "@/modules/transactions/transaction.model";
import { LedgerEntryModel } from "@/modules/transactions/ledger-entry.model";
import {
  createFinancialTransaction,
  createTransferTransaction,
  createCardPurchase,
  createCardPayment,
  TransactionServiceError,
} from "@/modules/transactions/transaction.service";
import { AccountModel } from "@/modules/accounts/account.model";
import { LoanModel } from "@/modules/loans/loan.model";
function parseDateFilter(value: string, isEndDate: boolean): {
  operator: "$gte" | "$lt" | "$lte";
  date: Date;
} | null {
  // Las fechas YYYY-MM-DD representan días completos en Bogotá.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day, 5));
    // Rechazar fechas inexistentes, como 2026-02-30.
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return null;
    }
    if (isEndDate) {
      date.setUTCDate(date.getUTCDate() + 1);
      return { operator: "$lt", date };
    }
    return { operator: "$gte", date };
  }
  // También se admiten timestamps ISO explícitos.
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return {
    operator: isEndDate ? "$lte" : "$gte",
    date,
  };
}
// GET: consultar movimientos del workspace.
export async function GET(request: Request) {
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
      permission: "transactions:read",
    });
    if (!access.authorized) {
      return NextResponse.json(
        {
          success: false,
          message: "No tienes permiso para consultar movimientos.",
        },
        {
          status: access.reason === "UNAUTHORIZED" ? 401 : 403,
        }
      );
    }
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type");
    const status = searchParams.get("status");
    const accountId = searchParams.get("accountId");
    const categoryId = searchParams.get("categoryId");
    const search = searchParams.get("search")?.trim() ?? "";
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");
    const allowedTypes = [
      "income",
      "expense",
      "transfer",
      "loan_disbursement",
      "loan_repayment",
      "debt_payment",
      "adjustment",
      "card_purchase",
      "card_interest",
      "card_refund",
      "card_payment",
    ];
    if (type && !allowedTypes.includes(type)) {
      return NextResponse.json(
        { success: false, message: "El tipo de movimiento no es válido." },
        { status: 400 }
      );
    }
    if (
      status &&
      !["pending", "confirmed", "cancelled"].includes(status)
    ) {
      return NextResponse.json(
        { success: false, message: "El estado no es válido." },
        { status: 400 }
      );
    }
    if (
      accountId &&
      !/^[a-f\d]{24}$/i.test(accountId)
    ) {
      return NextResponse.json(
        { success: false, message: "El identificador de cuenta no es válido." },
        { status: 400 }
      );
    }
    if (
      categoryId &&
      !/^[a-f\d]{24}$/i.test(categoryId)
    ) {
      return NextResponse.json(
        { success: false, message: "El identificador de categoría no es válido." },
        { status: 400 }
      );
    }
    if (search.length > 100) {
      return NextResponse.json(
        { success: false, message: "La búsqueda no puede superar 100 caracteres." },
        { status: 400 }
      );
    }
    const dateFilter: Record<string, Date> = {};
    if (startDate) {
      const parsed = parseDateFilter(startDate, false);
      if (!parsed) {
        return NextResponse.json(
          { success: false, message: "La fecha inicial no es válida." },
          { status: 400 }
        );
      }
      dateFilter[parsed.operator] = parsed.date;
    }
    if (endDate) {
      const parsed = parseDateFilter(endDate, true);
      if (!parsed) {
        return NextResponse.json(
          { success: false, message: "La fecha final no es válida." },
          { status: 400 }
        );
      }
      dateFilter[parsed.operator] = parsed.date;
    }
    const start = dateFilter.$gte;
    const end = dateFilter.$lt ?? dateFilter.$lte;
    if (start && end && start >= end) {
      return NextResponse.json(
        { success: false, message: "El rango de fechas no es válido." },
        { status: 400 }
      );
    }
    const rawPage = Number(searchParams.get("page") ?? 1);
    const rawLimit = Number(searchParams.get("limit") ?? 20);
    if (
      !Number.isInteger(rawPage) ||
      rawPage < 1 ||
      !Number.isInteger(rawLimit) ||
      rawLimit < 1
    ) {
      return NextResponse.json(
        { success: false, message: "La paginación no es válida." },
        { status: 400 }
      );
    }
    const page = rawPage;
    const limit = Math.min(rawLimit, 100);
    // Conectar antes de realizar consultas.
    await connectDB();
    // Cuentas visibles para el usuario, incluidas las archivadas.
    const accessibleAccounts = await AccountModel.find({
      workspaceId,
      $or: [
        { visibility: "shared" },
        { createdBy: user._id },
      ],
    })
      .select("_id")
      .lean();
    const accessibleAccountIds = accessibleAccounts.map(
      (account) => account._id
    );
    const accessibleAccountIdStrings = new Set(
      accessibleAccountIds.map((id) => id.toString())
    );
    // Los pagos de préstamos se relacionan con la cuenta del préstamo
    // mediante Loan.accountId y Transaction.loanId, no mediante
    // Transaction.accountId (que representa la cuenta desde la que se paga).
    const accessibleLoans = await LoanModel.find({
      workspaceId,
      accountId: { $in: accessibleAccountIds },
    })
      .select("_id accountId")
      .lean();
    const accessibleLoanIds = accessibleLoans.map((loan) => loan._id);
    // Una cuenta no accesible no debe permitir consultar movimientos.
    if (
      accountId &&
      !accessibleAccountIdStrings.has(accountId)
    ) {
      return NextResponse.json({
        success: true,
        data: [],
        pagination: {
          page,
          limit,
          total: 0,
          totalPages: 0,
        },
      });
    }
    const filters: Record<string, unknown> = {
      workspaceId,
      deletedAt: null,
    };
    const andFilters: Record<string, unknown>[] = [];
    // La transacción debe estar relacionada con una cuenta accesible.
    // Los pagos de préstamos también se resuelven mediante Loan.accountId.
    andFilters.push({
      $or: [
        { accountId: { $in: accessibleAccountIds } },
        { destinationAccountId: { $in: accessibleAccountIds } },
        { creditCardAccountId: { $in: accessibleAccountIds } },
        { loanId: { $in: accessibleLoanIds } },
      ],
    });
    if (type) filters.type = type;
    if (status) filters.status = status;
    // Filtro de cuenta: origen, destino, tarjeta o cuenta asociada al préstamo.
    if (accountId) {
      const accountLoanIds = accessibleLoans
        .filter((loan) => loan.accountId.toString() === accountId)
        .map((loan) => loan._id);

      andFilters.push({
        $or: [
          { accountId },
          { destinationAccountId: accountId },
          { creditCardAccountId: accountId },
          ...(accountLoanIds.length > 0
            ? [{ loanId: { $in: accountLoanIds } }]
            : []),
        ],
      });
    }
    // Categoría principal, distribución o comisión.
    if (categoryId) {
      andFilters.push({
        $or: [
          { categoryId },
          { "splits.categoryId": categoryId },
          { "fee.categoryId": categoryId },
        ],
      });
    }
    // Búsqueda literal por descripción.
    if (search) {
      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      andFilters.push({
        description: {
          $regex: escapedSearch,
          $options: "i",
        },
      });
    }
    if (startDate || endDate) {
      filters.date = dateFilter;
    }
    if (andFilters.length > 0) {
      filters.$and = andFilters;
    }
    const [transactions, total] = await Promise.all([
      TransactionModel.find(filters)
        .populate({
          path: "accountId",
          select: "name type currency",
          match: {
            workspaceId,
            $or: [
              { visibility: "shared" },
              { createdBy: user._id },
            ],
          },
        })
        .populate({
          path: "destinationAccountId",
          select: "name type currency",
          match: {
            workspaceId,
            $or: [
              { visibility: "shared" },
              { createdBy: user._id },
            ],
          },
        })
        .populate({
          path: "creditCardAccountId",
          select: "name type currency",
          match: {
            workspaceId,
            $or: [
              { visibility: "shared" },
              { createdBy: user._id },
            ],
          },
        })
        .populate({
          path: "categoryId",
          select: "name type icon color",
          match: { workspaceId },
        })
        .populate({
          path: "splits.categoryId",
          select: "name type icon color",
          match: { workspaceId },
        })
        .populate({
          path: "fee.categoryId",
          select: "name type icon color",
          match: { workspaceId },
        })
        .sort({ date: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      TransactionModel.countDocuments(filters),
    ]);

    // Detectar movimientos revertidos sin modificar su estado original.
    // La consulta se limita a los movimientos de la página actual y al workspace.
    const transactionIds = transactions.map((transaction) => transaction._id);
    const reversedTransactionIds = transactionIds.length > 0
      ? await LedgerEntryModel.distinct("transactionId", {
          workspaceId,
          transactionId: { $in: transactionIds },
          type: "reversal",
        })
      : [];
    const reversedTransactionIdSet = new Set(
      reversedTransactionIds.map((id) => id.toString())
    );

    return NextResponse.json({
      success: true,
      data: transactions.map((transaction) => ({
        ...transaction,
        id: transaction._id.toString(),
        workspaceId: transaction.workspaceId.toString(),
        createdBy: transaction.createdBy.toString(),
        reversed: reversedTransactionIdSet.has(transaction._id.toString()),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("[GET /api/v1/transactions]", error);
    return NextResponse.json(
      {
        success: false,
        message: "Error al consultar los movimientos.",
      },
      { status: 500 }
    );
  }
}
// POST: crear ingreso, gasto o transferencia.
export async function POST(request: Request) {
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
          message: "No tienes permiso para crear movimientos.",
        },
        {
          status: access.reason === "UNAUTHORIZED" ? 401 : 403,
        }
      );
    }
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, message: "El cuerpo de la petición no es válido." },
        { status: 400 }
      );
    }
    const data = body as Record<string, unknown>;
    const isTransfer = data.type === "transfer";
    const isCardPayment = data.type === "card_payment";
    const allowedFields = isTransfer
      ? [
          "type",
          "sourceAccountId",
          "destinationAccountId",
          "description",
          "amountMinor",
          "destinationAmountMinor",
          "date",
          "fee",
          "notes",
          "status",
          "idempotencyKey",
        ]
      : isCardPayment
      ? [
          "type",
          "paymentAccountId",
          "creditCardAccountId",
          "description",
          "amountMinor",
          "date",
          "notes",
          "status",
          "idempotencyKey",
        ]
      : [
          "accountId",
          "type",
          "description",
          "amountMinor",
          "currency",
          "date",
          "categoryId",
          "splits",
          "notes",
          "status",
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
      data.status !== undefined &&
      !["pending", "confirmed"].includes(data.status as string)
    ) {
      return NextResponse.json(
        { success: false, message: "El estado no es válido." },
        { status: 400 }
      );
    }
    if (
      data.date !== undefined &&
      (typeof data.date !== "string" ||
        Number.isNaN(new Date(data.date).getTime()))
    ) {
      return NextResponse.json(
        { success: false, message: "La fecha no es válida." },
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
      typeof data.idempotencyKey !== "string"
    ) {
      return NextResponse.json(
        { success: false, message: "La clave de idempotencia no es válida." },
        { status: 400 }
      );
    }
    const date =
      typeof data.date === "string" ? new Date(data.date) : undefined;
    // Crear transferencia.
    if (isTransfer) {
      const isValidObjectId = (value: unknown): value is string =>
        typeof value === "string" && /^[a-f\d]{24}$/i.test(value);
      if (
        !isValidObjectId(data.sourceAccountId) ||
        !isValidObjectId(data.destinationAccountId)
      ) {
        return NextResponse.json(
          { success: false, message: "Los identificadores de cuenta no son válidos." },
          { status: 400 }
        );
      }
      if (
        typeof data.description !== "string" ||
        data.description.trim().length < 2
      ) {
        return NextResponse.json(
          { success: false, message: "La descripción es obligatoria." },
          { status: 400 }
        );
      }
      if (
        typeof data.amountMinor !== "number" ||
        !Number.isSafeInteger(data.amountMinor) ||
        data.amountMinor <= 0
      ) {
        return NextResponse.json(
          { success: false, message: "El importe de origen no es válido." },
          { status: 400 }
        );
      }
      if (
        typeof data.destinationAmountMinor !== "number" ||
        !Number.isSafeInteger(data.destinationAmountMinor) ||
        data.destinationAmountMinor <= 0
      ) {
        return NextResponse.json(
          { success: false, message: "El importe de destino no es válido." },
          { status: 400 }
        );
      }
      let fee:
        | { amountMinor: number; categoryId: string }
        | null
        | undefined;
      if (data.fee !== undefined && data.fee !== null) {
        if (
          typeof data.fee !== "object" ||
          Array.isArray(data.fee)
        ) {
          return NextResponse.json(
            { success: false, message: "La comisión no es válida." },
            { status: 400 }
          );
        }
        const feeData = data.fee as Record<string, unknown>;
        const invalidFeeFields = Object.keys(feeData).filter(
          (field) => !["amountMinor", "categoryId"].includes(field)
        );
        if (invalidFeeFields.length > 0) {
          return NextResponse.json(
            { success: false, message: "La comisión contiene campos no permitidos." },
            { status: 400 }
          );
        }
        if (
          typeof feeData.amountMinor !== "number" ||
          !Number.isSafeInteger(feeData.amountMinor) ||
          feeData.amountMinor <= 0 ||
          !isValidObjectId(feeData.categoryId)
        ) {
          return NextResponse.json(
            { success: false, message: "Los datos de la comisión no son válidos." },
            { status: 400 }
          );
        }
        fee = {
          amountMinor: feeData.amountMinor,
          categoryId: feeData.categoryId,
        };
      }
      const result = await createTransferTransaction({
        workspaceId,
        userId: user._id.toString(),
        sourceAccountId: data.sourceAccountId,
        destinationAccountId: data.destinationAccountId,
        description: data.description,
        amountMinor: data.amountMinor,
        destinationAmountMinor: data.destinationAmountMinor,
        date,
        fee,
        notes: data.notes as string | null | undefined,
        status: data.status as "pending" | "confirmed" | undefined,
        idempotencyKey: data.idempotencyKey as string | undefined,
      });
      return NextResponse.json(
        {
          success: true,
          message: result.duplicate
            ? "La transferencia ya había sido registrada."
            : "Transferencia registrada correctamente.",
          data: {
            ...result.transaction,
            id: result.transaction._id.toString(),
          },
          duplicate: result.duplicate,
        },
        { status: result.duplicate ? 200 : 201 }
      );
    }
    // Crear pago de tarjeta de crédito.
    if (isCardPayment) {
      const isValidObjectId = (value: unknown): value is string =>
        typeof value === "string" && /^[a-f\d]{24}$/i.test(value);

      if (
        !isValidObjectId(data.paymentAccountId) ||
        !isValidObjectId(data.creditCardAccountId)
      ) {
        return NextResponse.json(
          { success: false, message: "Los identificadores de cuenta no son válidos." },
          { status: 400 }
        );
      }

      if (
        typeof data.description !== "string" ||
        data.description.trim().length < 2 ||
        data.description.trim().length > 150
      ) {
        return NextResponse.json(
          { success: false, message: "La descripción debe tener entre 2 y 150 caracteres." },
          { status: 400 }
        );
      }

      if (
        typeof data.amountMinor !== "number" ||
        !Number.isSafeInteger(data.amountMinor) ||
        data.amountMinor <= 0
      ) {
        return NextResponse.json(
          { success: false, message: "El importe no es válido." },
          { status: 400 }
        );
      }

      const result = await createCardPayment({
        workspaceId,
        userId: user._id.toString(),
        paymentAccountId: data.paymentAccountId,
        creditCardAccountId: data.creditCardAccountId,
        amountMinor: data.amountMinor,
        description: data.description.trim(),
        date,
        notes: data.notes as string | null | undefined,
        status: data.status as "pending" | "confirmed" | undefined,
        idempotencyKey: data.idempotencyKey as string | undefined,
      });

      return NextResponse.json(
        {
          success: true,
          message: result.duplicate
            ? "El pago de tarjeta ya había sido registrado."
            : "Pago de tarjeta registrado correctamente.",
          data: {
            ...result.transaction,
            id: result.transaction._id.toString(),
          },
          duplicate: result.duplicate,
        },
        { status: result.duplicate ? 200 : 201 }
      );
    }

    // Crear compra con tarjeta de crédito.
    if (data.type === "card_purchase") {
      const isValidObjectId = (value: unknown): value is string =>
        typeof value === "string" && /^[a-f\d]{24}$/i.test(value);
      if (!isValidObjectId(data.accountId)) {
        return NextResponse.json(
          { success: false, message: "La cuenta de tarjeta no es válida." },
          { status: 400 }
        );
      }
      if (
        typeof data.description !== "string" ||
        data.description.trim().length < 2 ||
        data.description.trim().length > 150
      ) {
        return NextResponse.json(
          { success: false, message: "La descripción debe tener entre 2 y 150 caracteres." },
          { status: 400 }
        );
      }
      if (
        typeof data.amountMinor !== "number" ||
        !Number.isSafeInteger(data.amountMinor) ||
        data.amountMinor <= 0
      ) {
        return NextResponse.json(
          { success: false, message: "El importe no es válido." },
          { status: 400 }
        );
      }
      if (
        typeof data.currency !== "string" ||
        data.currency.trim().length !== 3
      ) {
        return NextResponse.json(
          { success: false, message: "La moneda debe ser un código válido de tres caracteres." },
          { status: 400 }
        );
      }
      if (
        data.categoryId !== undefined &&
        data.categoryId !== null &&
        !isValidObjectId(data.categoryId)
      ) {
        return NextResponse.json(
          { success: false, message: "La categoría no es válida." },
          { status: 400 }
        );
      }
      if (
        data.splits !== undefined &&
        (!Array.isArray(data.splits) ||
          data.splits.length === 0 ||
          data.splits.some(
            (split: unknown) =>
              !split ||
              typeof split !== "object" ||
              Array.isArray(split) ||
              !isValidObjectId((split as Record<string, unknown>).categoryId) ||
              typeof (split as Record<string, unknown>).amountMinor !== "number" ||
              !Number.isSafeInteger((split as Record<string, unknown>).amountMinor) ||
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
      const result = await createCardPurchase({
        workspaceId,
        userId: user._id.toString(),
        accountId: data.accountId,
        description: data.description,
        amountMinor: data.amountMinor,
        currency: data.currency.trim().toUpperCase(),
        date,
        categoryId: data.categoryId as string | null | undefined,
        splits: data.splits as
          | { categoryId: string; amountMinor: number }[]
          | undefined,
        notes: data.notes as string | null | undefined,
        status: data.status as "pending" | "confirmed" | undefined,
        idempotencyKey: data.idempotencyKey as string | undefined,
      });
      return NextResponse.json(
        {
          success: true,
          message: result.duplicate
            ? "La compra con tarjeta ya había sido registrada."
            : "Compra con tarjeta registrada correctamente.",
          data: {
            ...result.transaction,
            id: result.transaction._id.toString(),
          },
          duplicate: result.duplicate,
        },
        { status: result.duplicate ? 200 : 201 }
      );
    }
    // Crear ingreso o gasto.
    if (!["income", "expense"].includes(data.type as string)) {
      return NextResponse.json(
        {
          success: false,
          message: "El tipo de movimiento no es válido.",
        },
        { status: 400 }
      );
    }
    if (
      typeof data.accountId !== "string" ||
      !/^[a-f\d]{24}$/i.test(data.accountId)
    ) {
      return NextResponse.json(
        { success: false, message: "La cuenta no es válida." },
        { status: 400 }
      );
    }
    if (
      typeof data.description !== "string" ||
      data.description.trim().length < 2
    ) {
      return NextResponse.json(
        { success: false, message: "La descripción es obligatoria." },
        { status: 400 }
      );
    }
    if (
      typeof data.amountMinor !== "number" ||
      !Number.isSafeInteger(data.amountMinor) ||
      data.amountMinor <= 0
    ) {
      return NextResponse.json(
        { success: false, message: "El importe no es válido." },
        { status: 400 }
      );
    }
    if (typeof data.currency !== "string") {
      return NextResponse.json(
        { success: false, message: "La moneda es obligatoria." },
        { status: 400 }
      );
    }
    if (
      data.categoryId !== undefined &&
      data.categoryId !== null &&
      typeof data.categoryId !== "string"
    ) {
      return NextResponse.json(
        { success: false, message: "La categoría no es válida." },
        { status: 400 }
      );
    }
    if (
      data.splits !== undefined &&
      (
        !Array.isArray(data.splits) ||
        data.splits.some(
          (split) =>
            !split ||
            typeof split !== "object" ||
            typeof split.categoryId !== "string" ||
            typeof split.amountMinor !== "number" ||
            !Number.isSafeInteger(split.amountMinor)
        )
      )
    ) {
      return NextResponse.json(
        { success: false, message: "Las divisiones por categoría no son válidas." },
        { status: 400 }
      );
    }
    const result = await createFinancialTransaction({
      workspaceId,
      userId: user._id.toString(),
      accountId: data.accountId,
      type: data.type as "income" | "expense",
      description: data.description,
      amountMinor: data.amountMinor,
      currency: data.currency,
      date,
      categoryId: data.categoryId as string | null | undefined,
      splits: data.splits as
        | { categoryId: string; amountMinor: number }[]
        | undefined,
      notes: data.notes as string | null | undefined,
      status: data.status as "pending" | "confirmed" | undefined,
      idempotencyKey: data.idempotencyKey as string | undefined,
    });
    return NextResponse.json(
      {
        success: true,
        message: result.duplicate
          ? "El movimiento ya había sido registrado."
          : "Movimiento registrado correctamente.",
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
    console.error("[POST /api/v1/transactions]", error);
    return NextResponse.json(
      { success: false, message: "Error al registrar el movimiento." },
      { status: 500 }
    );
  }
}
