import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

vi.mock("@/lib/mongodb/connection", () => ({
  connectDB: vi.fn(),
}));

vi.mock("@/modules/accounts/account.model", () => ({
  AccountModel: {
    findOne: recoveryMocks.accountFindOne,
    updateOne: recoveryMocks.accountUpdateOne,
  },
}));

const recoveryMocks = vi.hoisted(() => ({
  transactionFindOne: vi.fn(),
  transactionCreate: vi.fn(),
  loanFindOne: vi.fn(),
  paymentFindOne: vi.fn(),
  paymentCreate: vi.fn(),
  accountFindOne: vi.fn(),
  accountUpdateOne: vi.fn(),
  categoryFind: vi.fn(),
  categoryFindOne: vi.fn(),
  categoryCreate: vi.fn(),
  scheduleFindOne: vi.fn(),
  scheduleFind: vi.fn(),
  scheduleUpdateMany: vi.fn(),
  scheduleInsertMany: vi.fn(),
  ledgerInsertMany: vi.fn(),
}));

vi.mock("@/modules/transactions/transaction.model", () => ({
  TransactionModel: {
    findOne: recoveryMocks.transactionFindOne,
    create: recoveryMocks.transactionCreate,
  },
}));

vi.mock("@/modules/transactions/ledger-entry.model", () => ({
  LedgerEntryModel: { insertMany: recoveryMocks.ledgerInsertMany },
}));

vi.mock("@/modules/categories/category.model", () => ({
  CategoryModel: {
    find: recoveryMocks.categoryFind,
    findOne: recoveryMocks.categoryFindOne,
    create: recoveryMocks.categoryCreate,
  },
}));

vi.mock("./loan.model", () => ({
  LoanModel: {
    findOne: recoveryMocks.loanFindOne,
  },
}));

vi.mock("./loan-schedule.model", () => ({
  default: {
    findOne: recoveryMocks.scheduleFindOne,
    find: recoveryMocks.scheduleFind,
    updateMany: recoveryMocks.scheduleUpdateMany,
    insertMany: recoveryMocks.scheduleInsertMany,
  },
}));

vi.mock("./loan-payment.model", () => ({
  default: {
    findOne: recoveryMocks.paymentFindOne,
    create: recoveryMocks.paymentCreate,
  },
}));

import { connectDB } from "@/lib/mongodb/connection";
import {
  assertManualAllocationAllowed,
  registerLoanPayment,
  type RegisterLoanPaymentInput,
} from "./loan-payment.service";

const IDS = {
  workspaceId: "64b000000000000000000001",
  userId: "64b000000000000000000002",
  loanId: "64b000000000000000000003",
  paymentAccountId: "64b000000000000000000004",
  scheduleId: "64b000000000000000000005",
  interestCategoryId: "64b000000000000000000006",
  chargesCategoryId: "64b000000000000000000007",
};

const baseInput: RegisterLoanPaymentInput = {
  ...IDS,
  paymentDate: new Date("2027-01-15T12:00:00.000Z"),
  allocations: [
    {
      allocationType: "installment",
      scheduleId: IDS.scheduleId,
      principalMinor: 80_000,
      interestMinor: 10_000,
      otherChargesMinor: 0,
      interestCategoryId: IDS.interestCategoryId,
    },
  ],
};

describe("registerLoanPayment - validaciones iniciales", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rechaza un workspaceId inválido", async () => {
    await expect(
      registerLoanPayment({ ...baseInput, workspaceId: "invalid" }),
    ).rejects.toThrow("Workspace no es un identificador válido.");

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("rechaza un usuario inválido", async () => {
    await expect(
      registerLoanPayment({ ...baseInput, userId: "invalid" }),
    ).rejects.toThrow("Usuario no es un identificador válido.");

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("rechaza un préstamo inválido", async () => {
    await expect(
      registerLoanPayment({ ...baseInput, loanId: "invalid" }),
    ).rejects.toThrow("Préstamo no es un identificador válido.");

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("rechaza una cuenta de pago inválida", async () => {
    await expect(
      registerLoanPayment({ ...baseInput, paymentAccountId: "invalid" }),
    ).rejects.toThrow("Cuenta de pago no es un identificador válido.");

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("rechaza una fecha inválida", async () => {
    await expect(
      registerLoanPayment({
        ...baseInput,
        paymentDate: new Date("fecha-invalida"),
      }),
    ).rejects.toThrow("La fecha del pago no es válida.");

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("rechaza una lista de asignaciones vacía", async () => {
    await expect(
      registerLoanPayment({ ...baseInput, allocations: [] }),
    ).rejects.toThrow("Debes indicar al menos una asignación.");

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("rechaza una clave de idempotencia vacía o demasiado larga", async () => {
    await expect(
      registerLoanPayment({ ...baseInput, idempotencyKey: "   " }),
    ).rejects.toThrow("La clave de idempotencia no es válida.");

    await expect(
      registerLoanPayment({
        ...baseInput,
        idempotencyKey: "a".repeat(129),
      }),
    ).rejects.toThrow("La clave de idempotencia no es válida.");

    expect(connectDB).not.toHaveBeenCalled();
  });

  it.each([
    ["capital negativo", { principalMinor: -1 }],
    ["intereses negativos", { interestMinor: -1 }],
    ["cargos negativos", { otherChargesMinor: -1 }],
    ["capital decimal", { principalMinor: 1.5 }],
    ["intereses no seguros", { interestMinor: Number.MAX_SAFE_INTEGER + 1 }],
  ])("rechaza importes inválidos: %s", async (_label, changes) => {
    await expect(
      registerLoanPayment({
        ...baseInput,
        allocations: [{ ...baseInput.allocations[0], ...changes }],
      }),
    ).rejects.toThrow("debe ser un entero");

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("rechaza una asignación cuyo total es cero", async () => {
    await expect(
      registerLoanPayment({
        ...baseInput,
        allocations: [
          {
            allocationType: "installment",
            scheduleId: IDS.scheduleId,
            principalMinor: 0,
            interestMinor: 0,
            otherChargesMinor: 0,
          },
        ],
      }),
    ).rejects.toThrow("La asignación debe ser un entero positivo.");

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("requiere categoría cuando hay intereses", async () => {
    await expect(
      registerLoanPayment({
        ...baseInput,
        allocations: [
          {
            ...baseInput.allocations[0],
            interestCategoryId: null,
          },
        ],
      }),
    ).rejects.toThrow("Debes asignar una categoría a los intereses.");

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("no permite categoría de intereses si el importe es cero", async () => {
    await expect(
      registerLoanPayment({
        ...baseInput,
        allocations: [
          {
            ...baseInput.allocations[0],
            interestMinor: 0,
          },
        ],
      }),
    ).rejects.toThrow(
      "No puedes asignar una categoría a intereses con importe cero.",
    );

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("requiere categoría cuando hay otros cargos", async () => {
    await expect(
      registerLoanPayment({
        ...baseInput,
        allocations: [
          {
            ...baseInput.allocations[0],
            otherChargesMinor: 500,
          },
        ],
      }),
    ).rejects.toThrow("Debes asignar una categoría a los otros cargos.");

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("no permite categoría de cargos si el importe es cero", async () => {
    await expect(
      registerLoanPayment({
        ...baseInput,
        allocations: [
          {
            ...baseInput.allocations[0],
            otherChargesCategoryId: IDS.chargesCategoryId,
          },
        ],
      }),
    ).rejects.toThrow(
      "No puedes asignar una categoría a cargos con importe cero.",
    );

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("rechaza identificadores de categoría inválidos", async () => {
    await expect(
      registerLoanPayment({
        ...baseInput,
        allocations: [
          {
            ...baseInput.allocations[0],
            interestCategoryId: "invalid",
          },
        ],
      }),
    ).rejects.toThrow("Categoría de intereses no es un identificador válido.");

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("requiere scheduleId para una asignación de cuota", async () => {
    await expect(
      registerLoanPayment({
        ...baseInput,
        allocations: [
          {
            ...baseInput.allocations[0],
            scheduleId: null,
          },
        ],
      }),
    ).rejects.toThrow("Una asignación de cuota requiere un scheduleId.");

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("rechaza scheduleId inválido", async () => {
    await expect(
      registerLoanPayment({
        ...baseInput,
        allocations: [
          {
            ...baseInput.allocations[0],
            scheduleId: "invalid",
          },
        ],
      }),
    ).rejects.toThrow("Cuota no es un identificador válido.");

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("rechaza asignar dos veces la misma cuota", async () => {
    await expect(
      registerLoanPayment({
        ...baseInput,
        allocations: [
          baseInput.allocations[0],
          { ...baseInput.allocations[0] },
        ],
      }),
    ).rejects.toThrow("No puedes asignar dos veces el mismo pago a una cuota.");

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("solo permite capital en un abono extraordinario", async () => {
    await expect(
      registerLoanPayment({
        ...baseInput,
        allocations: [
          {
            allocationType: "principal_prepayment",
            principalMinor: 50_000,
            interestMinor: 1,
            otherChargesMinor: 0,
            interestCategoryId: IDS.interestCategoryId,
          },
        ],
      }),
    ).rejects.toThrow(
      "Un abono extraordinario debe aplicarse únicamente a capital, sin cuota ni categorías asociadas.",
    );

    expect(connectDB).not.toHaveBeenCalled();
  });

  it("rechaza un abono extraordinario sin capital positivo", async () => {
    await expect(
      registerLoanPayment({
        ...baseInput,
        allocations: [
          {
            allocationType: "principal_prepayment",
            principalMinor: 0,
            interestMinor: 100,
            otherChargesMinor: 0,
            interestCategoryId: IDS.interestCategoryId,
          },
        ],
      }),
    ).rejects.toThrow(
      "Un abono extraordinario debe aplicarse únicamente a capital, sin cuota ni categorías asociadas.",
    );

    expect(connectDB).not.toHaveBeenCalled();
  });
});

describe("registerLoanPayment - recuperación de idempotencia", () => {
  const duplicateIdempotencyError = {
    code: 11000,
    keyPattern: {
      workspaceId: 1,
      idempotencyKey: 1,
    },
    message: "E11000 duplicate key error index: workspaceId_1_idempotencyKey_1",
  };

  const existingLoan = {
    _id: IDS.loanId,
    type: "payable",
    currency: "COP",
  };

  const existingTransaction = {
    _id: "64b000000000000000000011",
    workspaceId: IDS.workspaceId,
    loanId: IDS.loanId,
    accountId: IDS.paymentAccountId,
    idempotencyKey: "payment-idempotency-001",
    type: "loan_repayment",
    amountMinor: 90_000,
    currency: "COP",
    createdBy: IDS.userId,
    deletedAt: null,
    date: baseInput.paymentDate,
    notes: null,
  };

  const existingPayment = {
    _id: "64b000000000000000000012",
    transactionId: existingTransaction._id,
    workspaceId: IDS.workspaceId,
    loanId: IDS.loanId,
    allocations: baseInput.allocations,
  };

  const session = {
    withTransaction: vi.fn(),
    endSession: vi.fn().mockResolvedValue(undefined),
  };

  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(connectDB).mockResolvedValue(mongoose);

    session.withTransaction.mockRejectedValue(duplicateIdempotencyError);

    vi.spyOn(mongoose, "startSession").mockResolvedValue(
      session as unknown as mongoose.ClientSession,
    );

    recoveryMocks.transactionFindOne.mockResolvedValue(existingTransaction);
    recoveryMocks.loanFindOne.mockResolvedValue(existingLoan);
    recoveryMocks.paymentFindOne.mockResolvedValue(existingPayment);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("recupera el pago original cuando ocurre E11000 por la clave de idempotencia", async () => {
    const result = await registerLoanPayment({
      ...baseInput,
      idempotencyKey: "payment-idempotency-001",
    });

    expect(result).toEqual({
      transaction: existingTransaction,
      payment: existingPayment,
      loan: existingLoan,
    });

    expect(recoveryMocks.transactionFindOne).toHaveBeenCalledWith({
      workspaceId: expect.any(mongoose.Types.ObjectId),
      idempotencyKey: "payment-idempotency-001",
    });

    expect(recoveryMocks.loanFindOne).toHaveBeenCalledWith({
      _id: expect.any(mongoose.Types.ObjectId),
      workspaceId: expect.any(mongoose.Types.ObjectId),
    });

    expect(recoveryMocks.paymentFindOne).toHaveBeenCalledWith({
      transactionId: existingTransaction._id,
      workspaceId: expect.any(mongoose.Types.ObjectId),
      loanId: expect.any(mongoose.Types.ObjectId),
    });

    expect(session.endSession).toHaveBeenCalledOnce();
  });

  it("rechaza la recuperación si la clave pertenece a una solicitud con datos diferentes", async () => {
    recoveryMocks.transactionFindOne.mockResolvedValue({
      ...existingTransaction,
      amountMinor: 95_000,
    });

    await expect(
      registerLoanPayment({
        ...baseInput,
        idempotencyKey: "payment-idempotency-001",
      }),
    ).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
      statusCode: 409,
    });

    expect(session.endSession).toHaveBeenCalledOnce();
  });

  it("no recupera un E11000 perteneciente a otro índice", async () => {
    session.withTransaction.mockRejectedValue({
      code: 11000,
      keyPattern: {
        transactionId: 1,
      },
      message: "E11000 duplicate key error",
    });

    await expect(
      registerLoanPayment({
        ...baseInput,
        idempotencyKey: "payment-idempotency-001",
      }),
    ).rejects.toMatchObject({
      code: 11000,
    });

    expect(recoveryMocks.transactionFindOne).not.toHaveBeenCalled();
    expect(recoveryMocks.loanFindOne).not.toHaveBeenCalled();
    expect(recoveryMocks.paymentFindOne).not.toHaveBeenCalled();
    expect(session.endSession).toHaveBeenCalledOnce();
  });

  it("propaga E11000 si no encuentra la transacción ganadora", async () => {
    recoveryMocks.transactionFindOne.mockResolvedValue(null);

    await expect(
      registerLoanPayment({
        ...baseInput,
        idempotencyKey: "payment-idempotency-001",
      }),
    ).rejects.toMatchObject({
      code: 11000,
    });

    expect(recoveryMocks.loanFindOne).not.toHaveBeenCalled();
    expect(recoveryMocks.paymentFindOne).not.toHaveBeenCalled();
  });

  it("devuelve conflicto si la transacción existe pero no tiene un pago asociado", async () => {
    recoveryMocks.paymentFindOne.mockResolvedValue(null);

    await expect(
      registerLoanPayment({
        ...baseInput,
        idempotencyKey: "payment-idempotency-001",
      }),
    ).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
      statusCode: 409,
    });
  });
});

describe("assertManualAllocationAllowed", () => {
  it("permite pagos manuales cuando no existe un cronograma persistido", () => {
    expect(() => assertManualAllocationAllowed(false)).not.toThrow();
  });

  it("rechaza pagos manuales cuando existe un cronograma persistido", () => {
    expect(() => assertManualAllocationAllowed(true)).toThrowError(
      expect.objectContaining({
        code: "PAYMENT_CONFLICT",
        statusCode: 409,
      }),
    );
  });
});

describe("registerLoanPayment - recálculo por abono extraordinario", () => {
  const session = {
    withTransaction: vi.fn(),
    endSession: vi.fn().mockResolvedValue(undefined),
  };

  const makeQuery = <T>(value: T) => ({
    select: vi.fn().mockReturnThis(),
    sort: vi.fn().mockReturnThis(),
    session: vi.fn().mockResolvedValue(value),
  });

  const makeSchedule = (overrides: Record<string, unknown> = {}) => ({
    _id: new mongoose.Types.ObjectId(),
    workspaceId: new mongoose.Types.ObjectId(IDS.workspaceId),
    loanId: new mongoose.Types.ObjectId(IDS.loanId),
    installmentNumber: 1,
    scheduleVersion: 1,
    dueDate: new Date("2027-02-15T12:00:00.000Z"),
    principalMinor: 3_000,
    interestMinor: 100,
    otherChargesMinor: 0,
    principalPaidMinor: 0,
    interestPaidMinor: 0,
    otherChargesPaidMinor: 0,
    balanceAfterMinor: 4_000,
    status: "pending",
    notes: null,
    createdBy: new mongoose.Types.ObjectId(IDS.userId),
    ...overrides,
  });

  const makeLoan = (overrides: Record<string, unknown> = {}) => ({
    _id: new mongoose.Types.ObjectId(IDS.loanId),
    workspaceId: new mongoose.Types.ObjectId(IDS.workspaceId),
    type: "payable",
    name: "Crédito de prueba",
    accountId: new mongoose.Types.ObjectId("64b000000000000000000008"),
    currency: "COP",
    outstandingPrincipalMinor: 7_000,
    currentScheduleVersion: 1,
    interestRate: "12",
    amortizationMethod: "french",
    paymentFrequency: "monthly",
    status: "active",
    save: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  });

  let loan: ReturnType<typeof makeLoan>;
  let schedules: ReturnType<typeof makeSchedule>[];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(connectDB).mockResolvedValue(mongoose);
    vi.spyOn(mongoose, "startSession").mockResolvedValue(
      session as unknown as mongoose.ClientSession,
    );
    session.withTransaction.mockImplementation(async (callback) => callback());
    session.endSession.mockResolvedValue(undefined);

    loan = makeLoan();
    schedules = [
      makeSchedule({
        installmentNumber: 1,
        principalMinor: 3_000,
        interestMinor: 300,
        principalPaidMinor: 3_000,
        interestPaidMinor: 300,
        balanceAfterMinor: 7_000,
        status: "paid",
      }),
      makeSchedule({
        installmentNumber: 2,
        principalMinor: 3_500,
        interestMinor: 200,
        balanceAfterMinor: 3_500,
      }),
      makeSchedule({
        installmentNumber: 3,
        principalMinor: 3_500,
        interestMinor: 100,
        balanceAfterMinor: 0,
        dueDate: new Date("2027-03-15T12:00:00.000Z"),
      }),
    ];

    recoveryMocks.loanFindOne.mockReturnValue(makeQuery(loan));
    recoveryMocks.accountFindOne.mockReturnValue(
      makeQuery({ _id: IDS.paymentAccountId }),
    );
    recoveryMocks.accountUpdateOne.mockResolvedValue({
      acknowledged: true,
      matchedCount: 1,
      modifiedCount: 1,
    });
    recoveryMocks.categoryFind.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      session: vi.fn().mockResolvedValue([]),
    });
    // getFinancialObligationsCategory consulta primero por key y luego
    // por nombre antes de crear la categoría predeterminada.
    recoveryMocks.categoryFindOne.mockReturnValue(makeQuery(null));
    recoveryMocks.categoryCreate.mockResolvedValue([
      {
        _id: new mongoose.Types.ObjectId(),
        workspaceId: new mongoose.Types.ObjectId(IDS.workspaceId),
        key: "financial_obligations",
        name: "Obligaciones financieras",
        type: "expense",
        parentId: null,
        status: "active",
      },
    ]);
    recoveryMocks.scheduleFind.mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      session: vi.fn().mockResolvedValue(schedules),
    });
    recoveryMocks.scheduleUpdateMany.mockResolvedValue({ modifiedCount: 2 });
    recoveryMocks.scheduleInsertMany.mockImplementation(
      async (documents) => documents,
    );
    recoveryMocks.transactionCreate.mockResolvedValue([
      { _id: new mongoose.Types.ObjectId() },
    ]);
    recoveryMocks.paymentCreate.mockResolvedValue([
      { _id: new mongoose.Types.ObjectId() },
    ]);
    recoveryMocks.ledgerInsertMany.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const prepaymentInput: RegisterLoanPaymentInput = {
    ...IDS,
    paymentDate: new Date("2027-01-15T12:00:00.000Z"),
    allocations: [
      {
        allocationType: "principal_prepayment",
        principalMinor: 1_000,
        interestMinor: 0,
        otherChargesMinor: 0,
      },
    ],
  };

  it("crea una nueva versión, conserva cuotas pagadas y reduce cuotas futuras", async () => {
    await registerLoanPayment(prepaymentInput);

    expect(recoveryMocks.scheduleUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({ scheduleVersion: 1, status: "pending" }),
      { $set: { status: "cancelled" } },
      { session },
    );

    const inserted = recoveryMocks.scheduleInsertMany.mock.calls[0][0];
    expect(inserted).toHaveLength(3);
    expect(inserted[0]).toMatchObject({
      installmentNumber: 1,
      scheduleVersion: 2,
      status: "paid",
      principalMinor: 3_000,
      principalPaidMinor: 3_000,
    });
    expect(
      inserted
        .slice(1)
        .every(
          (item: { scheduleVersion: number; status: string }) =>
            item.scheduleVersion === 2 && item.status === "pending",
        ),
    ).toBe(true);
    expect(
      inserted.reduce(
        (sum: number, item: { principalMinor: number }) =>
          sum + item.principalMinor,
        0,
      ),
    ).toBe(9_000);
    expect(loan.currentScheduleVersion).toBe(2);
    expect(loan.outstandingPrincipalMinor).toBe(6_000);
  });

  it("cancela las cuotas futuras cuando el abono liquida todo el capital", async () => {
    await registerLoanPayment({
      ...prepaymentInput,
      allocations: [
        {
          allocationType: "principal_prepayment",
          principalMinor: 7_000,
          interestMinor: 0,
          otherChargesMinor: 0,
        },
      ],
    });

    const inserted = recoveryMocks.scheduleInsertMany.mock.calls[0][0];
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      installmentNumber: 1,
      scheduleVersion: 2,
      status: "paid",
    });
    expect(loan.currentScheduleVersion).toBe(2);
    expect(loan.outstandingPrincipalMinor).toBe(0);
    expect(loan.status).toBe("paid");
  });

  it("rechaza el abono si existe una cuota parcial y no crea la transacción", async () => {
    schedules[1] = makeSchedule({
      installmentNumber: 2,
      principalMinor: 3_500,
      interestMinor: 200,
      principalPaidMinor: 500,
      status: "partial",
    });

    await expect(registerLoanPayment(prepaymentInput)).rejects.toMatchObject({
      code: "PAYMENT_CONFLICT",
      statusCode: 409,
    });

    expect(recoveryMocks.scheduleInsertMany).not.toHaveBeenCalled();
    expect(recoveryMocks.transactionCreate).not.toHaveBeenCalled();
    expect(loan.outstandingPrincipalMinor).toBe(7_000);
  });

  it("distribuye exactamente el capital restante en el sistema de capital variable", async () => {
    loan = makeLoan({ amortizationMethod: "variable_principal" });
    recoveryMocks.loanFindOne.mockReturnValue(makeQuery(loan));

    await registerLoanPayment(prepaymentInput);

    const future = recoveryMocks.scheduleInsertMany.mock.calls[0][0].filter(
      (item: { status: string }) => item.status === "pending",
    );
    expect(
      future.reduce(
        (sum: number, item: { principalMinor: number }) =>
          sum + item.principalMinor,
        0,
      ),
    ).toBe(6_000);
    expect(future).toHaveLength(2);
  });
});


describe("registerLoanPayment - categoría Obligaciones financieras", () => {
  const session = {
    withTransaction: vi.fn(),
    endSession: vi.fn().mockResolvedValue(undefined),
  };

  const makeQuery = <T>(value: T) => ({
    select: vi.fn().mockReturnThis(),
    sort: vi.fn().mockReturnThis(),
    session: vi.fn().mockResolvedValue(value),
  });

  const makeCategory = (overrides: Record<string, unknown> = {}) => ({
    _id: new mongoose.Types.ObjectId(),
    workspaceId: new mongoose.Types.ObjectId(IDS.workspaceId),
    key: "financial_obligations",
    name: "Obligaciones financieras",
    type: "expense",
    parentId: null,
    status: "active",
    save: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  });

  const payableLoan = {
    _id: new mongoose.Types.ObjectId(IDS.loanId),
    workspaceId: new mongoose.Types.ObjectId(IDS.workspaceId),
    accountId: new mongoose.Types.ObjectId("64b000000000000000000008"),
    type: "payable",
    name: "Crédito de prueba",
    currency: "COP",
    outstandingPrincipalMinor: 10_000,
    status: "active",
    save: vi.fn().mockResolvedValue(undefined),
  };

  const paymentInput: RegisterLoanPaymentInput = {
    ...IDS,
    paymentDate: new Date("2027-01-15T12:00:00.000Z"),
    allocations: [
      {
        allocationType: "manual",
        principalMinor: 1_000,
        interestMinor: 0,
        otherChargesMinor: 0,
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(connectDB).mockResolvedValue(mongoose);
    vi.spyOn(mongoose, "startSession").mockResolvedValue(
      session as unknown as mongoose.ClientSession,
    );
    session.withTransaction.mockImplementation(async (callback) => callback());
    session.endSession.mockResolvedValue(undefined);

    recoveryMocks.loanFindOne.mockReturnValue(makeQuery(payableLoan));
    recoveryMocks.accountUpdateOne.mockResolvedValue({
      acknowledged: true,
      matchedCount: 1,
      modifiedCount: 1,
    });
    recoveryMocks.accountFindOne.mockReturnValue(
      makeQuery({ _id: IDS.paymentAccountId }),
    );
    recoveryMocks.scheduleFindOne.mockReturnValue(makeQuery(null));
    recoveryMocks.categoryFindOne
      .mockReturnValueOnce(makeQuery(null))
      .mockReturnValueOnce(makeQuery(null));
    recoveryMocks.categoryFind.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      session: vi.fn().mockResolvedValue([]),
    });
    recoveryMocks.categoryCreate.mockImplementation(async (documents) =>
      documents.map((document: Record<string, unknown>) => ({
        ...document,
        _id: new mongoose.Types.ObjectId(),
      })),
    );
    recoveryMocks.transactionCreate.mockImplementation(async (documents) =>
      documents.map((document: Record<string, unknown>) => ({
        ...document,
        _id: new mongoose.Types.ObjectId(),
      })),
    );
    recoveryMocks.paymentCreate.mockResolvedValue([
      { _id: new mongoose.Types.ObjectId() },
    ]);
    recoveryMocks.ledgerInsertMany.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("crea la categoría predeterminada si no existe", async () => {
    const result = await registerLoanPayment(paymentInput);

    expect(recoveryMocks.categoryCreate).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          workspaceId: expect.any(mongoose.Types.ObjectId),
          key: "financial_obligations",
          name: "Obligaciones financieras",
          type: "expense",
          parentId: null,
          icon: "landmark",
          color: "#64748b",
          status: "active",
          createdBy: expect.any(mongoose.Types.ObjectId),
        }),
      ],
      { session },
    );

    expect(result.transaction).toMatchObject({
      type: "loan_repayment",
      amountMinor: 1_000,
      categoryId: expect.any(mongoose.Types.ObjectId),
    });
  });

  it("reutiliza la categoría predeterminada activa encontrada por su clave", async () => {
    const category = makeCategory();
    recoveryMocks.categoryFindOne.mockReset();
    recoveryMocks.categoryFindOne.mockReturnValueOnce(makeQuery(category));

    await registerLoanPayment(paymentInput);

    expect(recoveryMocks.categoryCreate).not.toHaveBeenCalled();
    expect(category.save).not.toHaveBeenCalled();
    expect(recoveryMocks.transactionCreate.mock.calls[0][0][0]).toMatchObject({
      categoryId: category._id,
    });
  });

  it("reutiliza una categoría manual compatible y le asigna la clave interna", async () => {
    const category = makeCategory({ key: undefined });
    recoveryMocks.categoryFindOne.mockReset();
    recoveryMocks.categoryFindOne
      .mockReturnValueOnce(makeQuery(null))
      .mockReturnValueOnce(makeQuery(category));

    await registerLoanPayment(paymentInput);

    expect(category.key).toBe("financial_obligations");
    expect(category.save).toHaveBeenCalledWith({ session });
    expect(recoveryMocks.categoryCreate).not.toHaveBeenCalled();
  });

  it("rechaza la categoría predeterminada si está archivada", async () => {
    const category = makeCategory({ status: "archived" });
    recoveryMocks.categoryFindOne.mockReset();
    recoveryMocks.categoryFindOne.mockReturnValueOnce(makeQuery(category));

    await expect(registerLoanPayment(paymentInput)).rejects.toMatchObject({
      code: "PAYMENT_CONFLICT",
      statusCode: 409,
    });

    expect(recoveryMocks.transactionCreate).not.toHaveBeenCalled();
  });

  it("rechaza la categoría predeterminada si tiene un tipo incompatible", async () => {
    const category = makeCategory({ type: "income" });
    recoveryMocks.categoryFindOne.mockReset();
    recoveryMocks.categoryFindOne.mockReturnValueOnce(makeQuery(category));

    await expect(registerLoanPayment(paymentInput)).rejects.toMatchObject({
      code: "PAYMENT_CONFLICT",
      statusCode: 409,
    });

    expect(recoveryMocks.transactionCreate).not.toHaveBeenCalled();
  });
});
