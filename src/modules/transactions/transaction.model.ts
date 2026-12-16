
import {
  InferSchemaType,
  Schema,
  model,
  models,
} from "mongoose";

const transactionSplitSchema = new Schema(
  {
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      required: true,
    },

    amountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: (value: number) =>
          Number.isSafeInteger(value),
        message: "El importe de la categoría debe ser un entero seguro.",
      },
    },
  },
  {
    _id: false,
  }
);

export type TransactionSplit = InferSchemaType<typeof transactionSplitSchema>;

const transactionExchangeSchema = new Schema(
  {
    fromCurrency: {
      type: String,
      required: true,
      uppercase: true,
      match: /^[A-Z]{3}$/,
    },

    toCurrency: {
      type: String,
      required: true,
      uppercase: true,
      match: /^[A-Z]{3}$/,
    },

    rate: {
      type: String,
      required: true,
      match: /^\d+(\.\d+)?$/,
    },

    convertedAmountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: (value: number) =>
          Number.isSafeInteger(value),
        message: "El importe convertido debe ser un entero seguro.",
      },
    },
  },
  {
    _id: false,
  }
);

const transactionFeeSchema = new Schema(
  {
    amountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: (value: number) =>
          Number.isSafeInteger(value),
        message: "La comisión debe ser un entero seguro.",
      },
    },

    currency: {
      type: String,
      required: true,
      uppercase: true,
      match: /^[A-Z]{3}$/,
    },

    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      required: true,
    },
  },
  {
    _id: false,
  }
);



const transactionAccountingEntrySchema = new Schema(
  {
    type: {
      type: String,
      enum: ["income", "expense"],
      required: true,
    },

    amountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: (value: number) => Number.isSafeInteger(value),
        message: "El importe contable debe ser un entero seguro.",
      },
    },

    concept: {
      type: String,
      enum: ["interest", "other_charges"],
      required: true,
    },

    scheduleId: {
      type: Schema.Types.ObjectId,
      ref: "LoanSchedule",
      default: null,
    },
  },
  {
    _id: false,
  }
);

const transactionSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },

    // Cuenta afectada o cuenta de origen.
    accountId: {
      type: Schema.Types.ObjectId,
      ref: "Account",
      required: true,
    },

    // Exclusivamente para transferencias.
    destinationAccountId: {
      type: Schema.Types.ObjectId,
      ref: "Account",
      default: null,
    },

    // Tarjeta de crédito asociada a un pago.
    creditCardAccountId: {
      type: Schema.Types.ObjectId,
      ref: "Account",
      default: null,
    },

    // Relación exclusiva de devoluciones de tarjeta.
    originalTransactionId: {
      type: Schema.Types.ObjectId,
      ref: "Transaction",
      default: null,
    },

    // Préstamo asociado a desembolsos y pagos.
    loanId: {
      type: Schema.Types.ObjectId,
      ref: "Loan",
      default: null,
    },

    // Relación y metadatos de una reversión completa.
    reversalOf: {
      type: Schema.Types.ObjectId,
      ref: "Transaction",
      default: null,
    },
    reversalReason: {
      type: String,
      trim: true,
      minlength: 5,
      maxlength: 500,
      default: null,
    },
    reversalType: {
      type: String,
      enum: ["income", "expense", "transfer"],
      default: null,
    },

    type: {
      type: String,
      enum: [
        "income",
        "expense",
        "transfer",
        "reversal",
        "loan_disbursement",
        "loan_repayment",
        "debt_payment",
        "adjustment",
        "card_purchase",
        "card_interest",
        "card_payment",
        "card_refund",
      ],
      required: true,
    },

    description: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 150,
    },

    date: {
      type: Date,
      required: true,
      default: Date.now,
    },

    // Para transferencias representa el importe de origen.
    amountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: (value: number) =>
          Number.isSafeInteger(value),
        message: "El importe debe ser un entero seguro.",
      },
    },

    // Para transferencias representa la moneda de origen.
    currency: {
      type: String,
      required: true,
      uppercase: true,
      match: /^[A-Z]{3}$/,
    },

    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      default: null,
    },

    splits: {
      type: [transactionSplitSchema],
      default: [],
    },

    exchange: {
      type: transactionExchangeSchema,
      default: null,
    },

    accountingEntries: {
      type: [transactionAccountingEntrySchema],
      default: [],
    },

    fee: {
      type: transactionFeeSchema,
      default: null,
    },

    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 128,
      default: null,
    },

    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: null,
    },

    status: {
      type: String,
      enum: ["pending", "confirmed", "cancelled"],
      required: true,
      default: "pending",
    },

    refundRevision: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: (value: number) => Number.isSafeInteger(value),
        message: "La revisión de reembolsos debe ser un entero seguro.",
      },
    },

    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    deletedAt: {
      type: Date,
      default: null,
    },
    deletedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: "transactions",
  }
);

// Validaciones de integridad de la operación.

transactionSchema.pre("validate", function () {
  if (this.type === "reversal") {
    if (!this.reversalOf || !this.reversalReason || !this.reversalType) {
      this.invalidate(
        "reversalOf",
        "Una reversión requiere operación original, motivo y tipo original."
      );
    }
    if (this.originalTransactionId || this.loanId || this.creditCardAccountId) {
      this.invalidate(
        "type",
        "Una reversión general no puede asociarse a devoluciones, préstamos ni tarjetas."
      );
    }
    if (!Number.isSafeInteger(this.amountMinor) || this.amountMinor <= 0) {
      this.invalidate("amountMinor", "El importe de la reversión debe ser un entero seguro mayor que cero.");
    }
    if (this.reversalType === "transfer") {
      if (!this.destinationAccountId || this.categoryId || this.splits.length > 0) {
        this.invalidate(
          "destinationAccountId",
          "La reversión de transferencia debe conservar destino y no tener categorías."
        );
      }
    } else {
      if (this.destinationAccountId || this.exchange || this.fee) {
        this.invalidate(
          "type",
          "Una reversión de ingreso o gasto no puede contener datos de transferencia."
        );
      }
      const hasCategory = Boolean(this.categoryId);
      const hasSplits = this.splits.length > 0;
      if (hasCategory === hasSplits) {
        this.invalidate("categoryId", "La reversión debe conservar una categoría principal o divisiones, pero no ambas.");
      }
      if (hasSplits) {
        const splitTotal = this.splits.reduce((sum, split) => sum + split.amountMinor, 0);
        if (!Number.isSafeInteger(splitTotal) || splitTotal !== this.amountMinor) {
          this.invalidate("splits", "Las divisiones de la reversión deben coincidir con el importe original.");
        }
      }
    }
    if (
      !this.reversalReason ||
      this.reversalReason.trim().length < 5 ||
      this.reversalReason.trim().length > 500
    ) {
      this.invalidate(
        "reversalReason",
        "La razón de reversión debe tener entre 5 y 500 caracteres."
      );
    }
    if (this.status !== "confirmed") {
      this.invalidate("status", "Una reversión debe quedar confirmada.");
    }
    return;
  }

  if (this.reversalOf || this.reversalReason || this.reversalType) {
    this.invalidate("reversalOf", "Los metadatos de reversión solo aplican al tipo reversal.");
  }

  // Los movimientos de préstamos deben identificar el préstamo asociado.
  const isLoanTransaction = [
    "loan_disbursement",
    "loan_repayment",
    "debt_payment",
  ].includes(this.type);

  if (isLoanTransaction && !this.loanId) {
    this.invalidate(
      "loanId",
      "Los movimientos de préstamos requieren un préstamo asociado."
    );
  }

  if (!isLoanTransaction && this.loanId) {
    this.invalidate(
      "loanId",
      "La referencia al préstamo solo aplica a movimientos de préstamos."
    );
  }


  // Validaciones de clasificación contable de préstamos.
  const isLoanPayment =
    this.type === "loan_repayment" ||
    this.type === "debt_payment";

  if (!isLoanPayment && this.accountingEntries.length > 0) {
    this.invalidate(
      "accountingEntries",
      "La clasificación contable solo aplica a pagos de préstamos."
    );
  }

  if (isLoanPayment) {
    if (this.splits.length > 0) {
      this.invalidate(
        "splits",
        "Los pagos de préstamos no admiten divisiones por categoría."
      );
    }

    // Ambos tipos de pago requieren una categoría principal reservada.
    if (!this.categoryId) {
      this.invalidate(
        "categoryId",
        "Los pagos de préstamos requieren una categoría principal."
      );
    }

    const expectedType =
      this.type === "loan_repayment" ? "expense" : "income";

    let accountingTotal = 0;

    for (const entry of this.accountingEntries) {
      if (entry.type !== expectedType) {
        this.invalidate(
          "accountingEntries",
          "El tipo contable no corresponde al tipo de préstamo."
        );
        break;
      }

      accountingTotal += entry.amountMinor;
    }

    if (
      !Number.isSafeInteger(accountingTotal) ||
      accountingTotal > this.amountMinor
    ) {
      this.invalidate(
        "accountingEntries",
        "La clasificación contable no puede superar el importe total del pago."
      );
    }

  }

  // Ingresos y gastos deben tener una categoría principal
  // o divisiones, pero nunca ambas opciones.
  if (
    this.type === "income" ||
    this.type === "expense" ||
    this.type === "card_purchase" ||
    this.type === "card_refund"
  ) {
    const hasCategory = Boolean(this.categoryId);
    const hasSplits = this.splits.length > 0;

    if (!hasCategory && !hasSplits) {
      this.invalidate(
        "categoryId",
        "Los ingresos y gastos deben tener una categoría o divisiones."
      );
    }

    if (hasCategory && hasSplits) {
      this.invalidate(
        "categoryId",
        "Utiliza una categoría principal o divisiones, no ambas."
      );
    }
  }

  // Validar divisiones por categoría.
  if (this.splits.length > 0) {
    const splitTotal = this.splits.reduce(
      (total, split) => total + split.amountMinor,
      0
    );

    if (
      !Number.isSafeInteger(splitTotal) ||
      splitTotal !== this.amountMinor
    ) {
      this.invalidate(
        "splits",
        "La suma de las categorías debe coincidir con el importe total."
      );
    }
  }

  // Validar cuenta de destino.
  if (this.type === "transfer") {
    if (!this.destinationAccountId) {
      this.invalidate(
        "destinationAccountId",
        "Una transferencia requiere una cuenta de destino."
      );
    }

    if (
      this.destinationAccountId &&
      this.accountId &&
      this.destinationAccountId.equals(this.accountId)
    ) {
      this.invalidate(
        "destinationAccountId",
        "La cuenta de origen y destino deben ser diferentes."
      );
    }

    if (this.categoryId || this.splits.length > 0) {
      this.invalidate(
        "categoryId",
        "Las transferencias no deben tener categorías."
      );
    }
  } else {
    if (this.destinationAccountId) {
      this.invalidate(
        "destinationAccountId",
        "Solo las transferencias pueden tener una cuenta de destino."
      );
    }

    if (this.exchange) {
      this.invalidate(
        "exchange",
        "La conversión de moneda solo aplica a transferencias."
      );
    }
  }

  // Validar comisión de transferencia.
  if (this.fee) {
    if (this.type !== "transfer") {
      this.invalidate(
        "fee",
        "La comisión solo puede asociarse a una transferencia."
      );
    }

    if (this.fee.currency !== this.currency) {
      this.invalidate(
        "fee.currency",
        "La comisión debe utilizar la moneda de origen."
      );
    }
  }

  // Validar conversión de moneda.
  if (this.exchange) {
    if (
      this.exchange.fromCurrency === this.exchange.toCurrency
    ) {
      this.invalidate(
        "exchange",
        "Las monedas de origen y destino deben ser diferentes."
      );
    }

    if (this.exchange.fromCurrency !== this.currency) {
      this.invalidate(
        "exchange.fromCurrency",
        "La moneda de origen debe coincidir con la moneda de la transacción."
      );
    }

    const rate = Number(this.exchange.rate);

    if (!Number.isFinite(rate) || rate <= 0) {
      this.invalidate(
        "exchange.rate",
        "La tasa de cambio debe ser mayor que cero."
      );
    }
  }

  // Validaciones específicas de operaciones con tarjeta.
  const isCardPayment = this.type === "card_payment";
  const isCardRefund = this.type === "card_refund";

  // Los pagos requieren una tarjeta de destino.
  if (isCardPayment && !this.creditCardAccountId) {
    this.invalidate(
      "creditCardAccountId",
      "Un pago requiere una tarjeta de crédito."
    );
  }

  // La cuenta de origen y la tarjeta deben ser diferentes.
  if (
    isCardPayment &&
    this.creditCardAccountId &&
    this.accountId &&
    this.creditCardAccountId.equals(this.accountId)
  ) {
    this.invalidate(
      "creditCardAccountId",
      "La cuenta de origen y la tarjeta deben ser diferentes."
    );
  }

  // Solo los pagos pueden utilizar creditCardAccountId.
  if (!isCardPayment && this.creditCardAccountId) {
    this.invalidate(
      "creditCardAccountId",
      "Este campo solo aplica a pagos de tarjeta."
    );
  }

  // Las devoluciones requieren una compra original.
  if (isCardRefund && !this.originalTransactionId) {
    this.invalidate(
      "originalTransactionId",
      "Una devolución requiere la compra original."
    );
  }

  // Solo las devoluciones pueden referenciar una compra original.
  if (!isCardRefund && this.originalTransactionId) {
    this.invalidate(
      "originalTransactionId",
      "La compra original solo aplica a devoluciones."
    );
  }

  // Los pagos no deben tener categorías.
  if (
    isCardPayment &&
    (this.categoryId || this.splits.length > 0)
  ) {
    this.invalidate(
      "categoryId",
      "Los pagos de tarjeta no deben tener categorías."
    );
  }

  // Los intereses requieren una categoría individual.
  if (this.type === "card_interest") {
    if (!this.categoryId || this.splits.length > 0) {
      this.invalidate(
        "categoryId",
        "Los intereses requieren una categoría principal."
      );
    }
  }
});

// Historial de transacciones.
transactionSchema.index({
  workspaceId: 1,
  date: -1,
});

// Filtrar por tipo y estado.
transactionSchema.index({
  workspaceId: 1,
  type: 1,
  status: 1,
});

// Consultar movimientos por categoría.
transactionSchema.index({
  workspaceId: 1,
  categoryId: 1,
  date: -1,
});

// Consultar movimientos por cuenta.
transactionSchema.index({
  workspaceId: 1,
  accountId: 1,
  date: -1,
});

// Consultar transferencias recibidas.
transactionSchema.index({
  workspaceId: 1,
  destinationAccountId: 1,
  date: -1,
});

// Evitar solicitudes duplicadas dentro del workspace.
transactionSchema.index(
  {
    workspaceId: 1,
    idempotencyKey: 1,
  },
  {
    unique: true,
    partialFilterExpression: {
      idempotencyKey: { $type: "string" },
    },
  }
);

// Consultar devoluciones asociadas a una compra.
transactionSchema.index({
  workspaceId: 1,
  originalTransactionId: 1,
  status: 1,
});

// Una transacción original solo puede tener una reversión completa.
transactionSchema.index(
  { workspaceId: 1, reversalOf: 1 },
  {
    unique: true,
    partialFilterExpression: { reversalOf: { $type: "objectId" } },
  }
);

// Consultar movimientos asociados a un préstamo.
transactionSchema.index({
  workspaceId: 1,
  loanId: 1,
  date: -1,
});

export type Transaction = InferSchemaType<
  typeof transactionSchema
>;

export const TransactionModel =
  models.Transaction ??
  model("Transaction", transactionSchema);
