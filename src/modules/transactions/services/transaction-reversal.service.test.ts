import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose, { Types } from "mongoose";

const mocks = vi.hoisted(() => ({
  connectDB: vi.fn(),
  transactionFindOne: vi.fn(),
  transactionFindById: vi.fn(),
  transactionCreate: vi.fn(),
  ledgerFind: vi.fn(),
  ledgerCreate: vi.fn(),
  accountFind: vi.fn(),
}));

vi.mock("@/lib/mongodb/connection", () => ({
  connectDB: mocks.connectDB,
}));

vi.mock("@/modules/transactions/transaction.model", () => ({
  TransactionModel: {
    findOne: mocks.transactionFindOne,
    findById: mocks.transactionFindById,
    create: mocks.transactionCreate,
  },
}));

vi.mock("@/modules/transactions/ledger-entry.model", () => ({
  LedgerEntryModel: {
    find: mocks.ledgerFind,
    create: mocks.ledgerCreate,
  },
}));

vi.mock("@/modules/accounts/account.model", () => ({
  AccountModel: {
    find: mocks.accountFind,
  },
}));

import { reverseFinancialTransaction } from "./transaction-reversal.service";

const IDS = {
  workspaceId: "64b000000000000000000001",
  userId: "64b000000000000000000002",
  transactionId: "64b000000000000000000003",
  accountId: "64b000000000000000000004",
  destinationAccountId: "64b000000000000000000005",
  categoryId: "64b000000000000000000006",
};

const input = {
  workspaceId: IDS.workspaceId,
  userId: IDS.userId,
  transactionId: IDS.transactionId,
  reason: "Movimiento registrado por error",
  idempotencyKey: "reverse-request-001",
};

const session = {
  withTransaction: vi.fn(),
  endSession: vi.fn().mockResolvedValue(undefined),
};

const makeQuery = <T,>(value: T) => ({
  lean: vi.fn().mockResolvedValue(value),
  session: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  then: (resolve: (result: T) => unknown) => Promise.resolve(value).then(resolve),
});

const makeOriginal = (overrides: Record<string, unknown> = {}) => ({
  _id: new Types.ObjectId(IDS.transactionId),
  workspaceId: new Types.ObjectId(IDS.workspaceId),
  accountId: new Types.ObjectId(IDS.accountId),
  destinationAccountId: null,
  type: "expense",
  description: "Compra de prueba",
  amountMinor: 25_000,
  currency: "COP",
  categoryId: new Types.ObjectId(IDS.categoryId),
  splits: [],
  exchange: null,
  fee: null,
  status: "confirmed",
  deletedAt: null,
  reversalOf: null,
  originalTransactionId: null,
  loanId: null,
  ...overrides,
});

const makeEntry = (overrides: Record<string, unknown> = {}) => ({
  _id: new Types.ObjectId(),
  workspaceId: new Types.ObjectId(IDS.workspaceId),
  transactionId: new Types.ObjectId(IDS.transactionId),
  accountId: new Types.ObjectId(IDS.accountId),
  type: "transaction",
  amountMinor: -25_000,
  currency: "COP",
  ...overrides,
});

const makeAccount = (overrides: Record<string, unknown> = {}) => ({
  _id: new Types.ObjectId(IDS.accountId),
  type: "bank",
  currency: "COP",
  ...overrides,
});

describe("reverseFinancialTransaction", () => {
  let original: ReturnType<typeof makeOriginal>;
  let entries: ReturnType<typeof makeEntry>[];
  let createdReversal: Record<string, unknown>;

  beforeEach(() => {
    vi.clearAllMocks();

    original = makeOriginal();
    entries = [makeEntry()];
    createdReversal = {
      _id: new Types.ObjectId(),
      ...input,
      type: "reversal",
      status: "confirmed",
    };

    mocks.connectDB.mockResolvedValue(mongoose);

    session.withTransaction.mockImplementation(async (callback) => callback());
    session.endSession.mockResolvedValue(undefined);
    vi.spyOn(mongoose, "startSession").mockResolvedValue(
      session as unknown as mongoose.ClientSession,
    );

    // Primera consulta: idempotencia. Segunda consulta: transacción original.
    mocks.transactionFindOne
      .mockReturnValueOnce(makeQuery(null))
      .mockReturnValueOnce(makeQuery(original));

    mocks.ledgerFind.mockReturnValue(makeQuery(entries));
    mocks.accountFind.mockReturnValue(makeQuery([makeAccount()]));
    mocks.transactionCreate.mockResolvedValue([createdReversal]);
    mocks.transactionFindById.mockReturnValue(makeQuery(createdReversal));
    mocks.ledgerCreate.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rechaza identificadores inválidos antes de conectar a MongoDB", async () => {
    await expect(
      reverseFinancialTransaction({ ...input, transactionId: "invalid" }),
    ).rejects.toThrow("Los identificadores proporcionados no son válidos.");

    expect(mocks.connectDB).not.toHaveBeenCalled();
  });

  it("rechaza un motivo menor de cinco caracteres", async () => {
    await expect(
      reverseFinancialTransaction({ ...input, reason: "mal" }),
    ).rejects.toThrow("El motivo debe tener entre 5 y 500 caracteres.");

    expect(mocks.connectDB).not.toHaveBeenCalled();
  });

  it("rechaza una clave de idempotencia inválida", async () => {
    await expect(
      reverseFinancialTransaction({ ...input, idempotencyKey: "short" }),
    ).rejects.toThrow(
      "La clave de idempotencia debe tener entre 8 y 128 caracteres.",
    );

    expect(mocks.connectDB).not.toHaveBeenCalled();
  });

  it("devuelve la reversión existente cuando se repite la misma solicitud", async () => {
    const existing = {
      reversalOf: new Types.ObjectId(IDS.transactionId),
      reversalReason: input.reason,
      type: "reversal",
    };
    mocks.transactionFindOne.mockReset();
    mocks.transactionFindOne.mockReturnValueOnce(makeQuery(existing));

    const result = await reverseFinancialTransaction(input);

    expect(result).toEqual({ transaction: existing, duplicate: true });
    expect(session.withTransaction).not.toHaveBeenCalled();
  });

  it("no devuelve una reversión idempotente si el usuario perdió acceso a la cuenta", async () => {
    const existing = {
      reversalOf: new Types.ObjectId(IDS.transactionId),
      reversalReason: input.reason,
      type: "reversal",
    };
    mocks.transactionFindOne.mockReset();
    mocks.transactionFindOne.mockReturnValueOnce(makeQuery(existing));
    mocks.ledgerFind.mockReturnValueOnce(makeQuery(entries));
    mocks.accountFind.mockReturnValueOnce(makeQuery([]));

    await expect(reverseFinancialTransaction(input)).rejects.toMatchObject({
      status: 403,
    });
    expect(mocks.accountFind).toHaveBeenCalled();
    expect(session.withTransaction).not.toHaveBeenCalled();
  });

  it("rechaza reutilizar la clave de idempotencia con otro motivo", async () => {
    mocks.transactionFindOne.mockReset();
    mocks.transactionFindOne.mockReturnValueOnce(
      makeQuery({
        reversalOf: new Types.ObjectId(IDS.transactionId),
        reversalReason: "Otro motivo diferente",
        type: "reversal",
      }),
    );

    await expect(reverseFinancialTransaction(input)).rejects.toMatchObject({
      status: 409,
    });
  });

  it("crea una reversión de gasto y un asiento contable inverso", async () => {
    const result = await reverseFinancialTransaction(input);

    expect(result).toMatchObject({
      transaction: createdReversal,
      duplicate: false,
    });
    expect(mocks.transactionCreate).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          type: "reversal",
          reversalOf: original._id,
          reversalType: "expense",
          reversalReason: input.reason,
          amountMinor: 25_000,
          currency: "COP",
          categoryId: original.categoryId,
          status: "confirmed",
          idempotencyKey: input.idempotencyKey,
        }),
      ],
      { session },
    );
    expect(mocks.ledgerCreate).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          transactionId: createdReversal._id,
          accountId: entries[0].accountId,
          type: "reversal",
          amountMinor: 25_000,
          currency: "COP",
          reversalOf: entries[0]._id,
        }),
      ],
      { session, ordered: true },
    );
    expect(session.endSession).toHaveBeenCalledOnce();
  });

  it("conserva las divisiones de categoría al revertir un ingreso", async () => {
    const splitCategoryId = new Types.ObjectId();
    original = makeOriginal({
      type: "income",
      amountMinor: 30_000,
      categoryId: null,
      splits: [{ categoryId: splitCategoryId, amountMinor: 30_000 }],
    });
    entries = [makeEntry({ amountMinor: 30_000 })];
    mocks.transactionFindOne.mockReset();
    mocks.transactionFindOne
      .mockReturnValueOnce(makeQuery(null))
      .mockReturnValueOnce(makeQuery(original));
    mocks.ledgerFind.mockReturnValue(makeQuery(entries));

    await reverseFinancialTransaction(input);

    expect(mocks.transactionCreate).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          reversalType: "income",
          categoryId: null,
          splits: [{ categoryId: splitCategoryId, amountMinor: 30_000 }],
        }),
      ],
      { session },
    );
  });

  it("rechaza transacciones pendientes", async () => {
    original = makeOriginal({ status: "pending" });
    mocks.transactionFindOne.mockReset();
    mocks.transactionFindOne
      .mockReturnValueOnce(makeQuery(null))
      .mockReturnValueOnce(makeQuery(original));

    await expect(reverseFinancialTransaction(input)).rejects.toThrow(
      "Solo se pueden revertir transacciones confirmadas.",
    );

    expect(mocks.transactionCreate).not.toHaveBeenCalled();
    expect(mocks.ledgerCreate).not.toHaveBeenCalled();
  });

  it("rechaza tipos de transacción fuera de la primera fase", async () => {
    original = makeOriginal({ type: "card_purchase" });
    mocks.transactionFindOne.mockReset();
    mocks.transactionFindOne
      .mockReturnValueOnce(makeQuery(null))
      .mockReturnValueOnce(makeQuery(original));

    await expect(reverseFinancialTransaction(input)).rejects.toThrow(
      "Este tipo de operación todavía no admite reversión.",
    );
  });

  it("rechaza cuentas de préstamos o tarjetas", async () => {
    mocks.accountFind.mockReturnValue(
      makeQuery([makeAccount({ type: "loan_liability" })]),
    );

    await expect(reverseFinancialTransaction(input)).rejects.toThrow(
      "La operación involucra cuentas o monedas no compatibles con la reversión general.",
    );

    expect(mocks.transactionCreate).not.toHaveBeenCalled();
  });

  it("rechaza si no existen asientos contables originales", async () => {
    mocks.ledgerFind.mockReturnValue(makeQuery([]));

    await expect(reverseFinancialTransaction(input)).rejects.toThrow(
      "No se encontraron movimientos contables para revertir.",
    );

    expect(mocks.transactionCreate).not.toHaveBeenCalled();
  });

  it("rechaza una cuenta cuya moneda no coincide con el asiento", async () => {
    mocks.accountFind.mockReturnValue(
      makeQuery([makeAccount({ currency: "USD" })]),
    );

    await expect(reverseFinancialTransaction(input)).rejects.toThrow(
      "La operación involucra cuentas o monedas no compatibles con la reversión general.",
    );
  });

  it("revierte una transferencia con comisión y conserva sus importes originales", async () => {
    original = makeOriginal({
      type: "transfer",
      amountMinor: 100_000,
      accountId: new Types.ObjectId(IDS.accountId),
      destinationAccountId: new Types.ObjectId(IDS.destinationAccountId),
      currency: "COP",
      fee: { amountMinor: 2_500, currency: "COP" },
      exchange: null,
      categoryId: null,
      splits: [],
    });
    entries = [
      makeEntry({
        type: "transfer_out",
        accountId: original.accountId,
        amountMinor: -100_000,
        currency: "COP",
      }),
      makeEntry({
        type: "transfer_in",
        accountId: original.destinationAccountId,
        amountMinor: 100_000,
        currency: "COP",
      }),
      makeEntry({
        type: "fee",
        accountId: original.accountId,
        amountMinor: -2_500,
        currency: "COP",
      }),
    ];
    mocks.transactionFindOne.mockReset();
    mocks.transactionFindOne
      .mockReturnValueOnce(makeQuery(null))
      .mockReturnValueOnce(makeQuery(original));
    mocks.ledgerFind.mockReturnValue(makeQuery(entries));
    mocks.accountFind.mockReturnValue(makeQuery([
      makeAccount({ _id: original.accountId }),
      makeAccount({ _id: original.destinationAccountId }),
    ]));

    await reverseFinancialTransaction(input);

    expect(mocks.transactionCreate).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          type: "reversal",
          reversalType: "transfer",
          amountMinor: 100_000,
          fee: original.fee,
        }),
      ],
      { session },
    );
    expect(mocks.ledgerCreate).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ accountId: original.accountId, amountMinor: 100_000 }),
        expect.objectContaining({ accountId: original.destinationAccountId, amountMinor: -100_000 }),
        expect.objectContaining({ accountId: original.accountId, amountMinor: 2_500 }),
      ]),
      { session, ordered: true },
    );
    expect(mocks.ledgerCreate.mock.calls[0][0]).toHaveLength(3);
  });

  it("revierte una transferencia entre monedas usando los importes históricos", async () => {
    original = makeOriginal({
      type: "transfer",
      amountMinor: 100_000,
      accountId: new Types.ObjectId(IDS.accountId),
      destinationAccountId: new Types.ObjectId(IDS.destinationAccountId),
      currency: "COP",
      fee: null,
      exchange: {
        fromCurrency: "COP",
        toCurrency: "USD",
        rate: "0.00025",
        convertedAmountMinor: 25,
      },
      categoryId: null,
      splits: [],
    });
    entries = [
      makeEntry({
        type: "transfer_out",
        accountId: original.accountId,
        amountMinor: -100_000,
        currency: "COP",
      }),
      makeEntry({
        type: "transfer_in",
        accountId: original.destinationAccountId,
        amountMinor: 25,
        currency: "USD",
      }),
    ];
    mocks.transactionFindOne.mockReset();
    mocks.transactionFindOne
      .mockReturnValueOnce(makeQuery(null))
      .mockReturnValueOnce(makeQuery(original));
    mocks.ledgerFind.mockReturnValue(makeQuery(entries));
    mocks.accountFind.mockReturnValue(makeQuery([
      makeAccount({ _id: original.accountId, currency: "COP" }),
      makeAccount({ _id: original.destinationAccountId, currency: "USD" }),
    ]));

    await reverseFinancialTransaction(input);

    expect(mocks.ledgerCreate).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ amountMinor: 100_000, currency: "COP" }),
        expect.objectContaining({ amountMinor: -25, currency: "USD" }),
      ]),
      { session, ordered: true },
    );
  });

  it("permite revertir usando cuentas archivadas que siguen perteneciendo al workspace", async () => {
    const archivedAccount = makeAccount({ status: "archived" });
    mocks.accountFind.mockReturnValue(makeQuery([archivedAccount]));

    await expect(reverseFinancialTransaction(input)).resolves.toMatchObject({
      duplicate: false,
    });
    expect(mocks.accountFind).toHaveBeenCalled();
  });

  it("rechaza si una de las cuentas relacionadas ya no existe o no es accesible", async () => {
    mocks.accountFind.mockReturnValue(makeQuery([]));

    await expect(reverseFinancialTransaction(input)).rejects.toMatchObject({
      status: 403,
    });
    expect(mocks.transactionCreate).not.toHaveBeenCalled();
    expect(mocks.ledgerCreate).not.toHaveBeenCalled();
  });

  it("rechaza una segunda reversión aunque use otra clave de idempotencia", async () => {
    const existingReversal = {
      _id: new Types.ObjectId(),
      reversalOf: new Types.ObjectId(IDS.transactionId),
      reversalReason: "Primera reversión",
      type: "reversal",
    };

    mocks.transactionCreate.mockRejectedValueOnce({ code: 11000 });
    mocks.transactionFindOne.mockReset();
    mocks.transactionFindOne
      .mockReturnValueOnce(makeQuery(null)) // No existe esa clave.
      .mockReturnValueOnce(makeQuery(original)) // Transacción original.
      .mockReturnValueOnce(makeQuery(null)) // Recuperación por clave.
      .mockReturnValueOnce(makeQuery(existingReversal)); // Ya existe reversión original.

    await expect(
      reverseFinancialTransaction({
        ...input,
        idempotencyKey: "reverse-request-002",
      }),
    ).rejects.toMatchObject({ status: 409 });

    expect(mocks.ledgerCreate).not.toHaveBeenCalled();
  });

  it("recupera una solicitud concurrente si otra petición creó la misma reversión", async () => {
    const completedReversal = {
      _id: new Types.ObjectId(),
      reversalOf: new Types.ObjectId(IDS.transactionId),
      reversalReason: input.reason,
      type: "reversal",
    };

    mocks.transactionCreate.mockRejectedValueOnce({ code: 11000 });
    mocks.transactionFindOne.mockReset();
    mocks.transactionFindOne
      .mockReturnValueOnce(makeQuery(null))
      .mockReturnValueOnce(makeQuery(original))
      .mockReturnValueOnce(makeQuery({
        ...completedReversal,
        idempotencyKey: input.idempotencyKey,
      }))
      .mockReturnValueOnce(makeQuery(completedReversal));

    const result = await reverseFinancialTransaction(input);

    expect(result).toEqual({
      transaction: expect.objectContaining({
        reversalOf: completedReversal.reversalOf,
        reversalReason: input.reason,
      }),
      duplicate: true,
    });
  });

});
