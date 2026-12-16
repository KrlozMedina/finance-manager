import {
  InferSchemaType,
  Schema,
  Types,
  model,
  models,
} from "mongoose";

const loanScheduleSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },

    loanId: {
      type: Schema.Types.ObjectId,
      ref: "Loan",
      required: true,
    },

    installmentNumber: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "El número de cuota debe ser un entero seguro.",
      },
    },

    // Permite conservar cronogramas anteriores cuando se recalculan
    // cuotas futuras por abonos extraordinarios o cambios contractuales.
    scheduleVersion: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "La versión del cronograma debe ser un entero positivo.",
      },
    },

    dueDate: {
      type: Date,
      required: true,
    },

    principalMinor: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "El capital debe ser un entero seguro.",
      },
    },

    interestMinor: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "Los intereses deben ser un entero seguro.",
      },
    },

    otherChargesMinor: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "Los cargos deben ser enteros seguros.",
      },
    },

    // Valores aplicados a pagos confirmados. Se actualizan en la misma
    // transacción MongoDB que crea LoanPayment y sus LedgerEntry.
    principalPaidMinor: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "El capital pagado debe ser un entero seguro.",
      },
    },

    interestPaidMinor: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "Los intereses pagados deben ser un entero seguro.",
      },
    },

    otherChargesPaidMinor: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "Los cargos pagados deben ser enteros seguros.",
      },
    },

    // Saldo de capital proyectado al terminar esta cuota.
    // Es un dato del cronograma, no sustituye el saldo calculado desde Ledger.
    balanceAfterMinor: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "El saldo posterior debe ser un entero seguro.",
      },
    },

    status: {
      type: String,
      enum: ["pending", "partial", "paid", "cancelled"],
      required: true,
      default: "pending",
    },

    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },

    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: "loanSchedules",
  }
);

loanScheduleSchema.pre("validate", function () {
  const scheduledTotal =
    this.principalMinor +
    this.interestMinor +
    this.otherChargesMinor;

  if (!Number.isSafeInteger(scheduledTotal) || scheduledTotal <= 0) {
    this.invalidate(
      "principalMinor",
      "La cuota debe tener un importe programado mayor que cero."
    );
  }

  const paidAmounts = [
    this.principalPaidMinor,
    this.interestPaidMinor,
    this.otherChargesPaidMinor,
  ];

  if (
    paidAmounts.some(
      (amount) => !Number.isSafeInteger(amount) || amount < 0
    )
  ) {
    this.invalidate(
      "principalPaidMinor",
      "Los importes pagados deben ser enteros seguros no negativos."
    );
    return;
  }

  if (
    this.principalPaidMinor > this.principalMinor ||
    this.interestPaidMinor > this.interestMinor ||
    this.otherChargesPaidMinor > this.otherChargesMinor
  ) {
    this.invalidate(
      "status",
      "Los importes pagados no pueden superar los importes programados."
    );
    return;
  }

  const totalPaid =
    this.principalPaidMinor +
    this.interestPaidMinor +
    this.otherChargesPaidMinor;

  if (this.status === "paid" && totalPaid !== scheduledTotal) {
    this.invalidate(
      "status",
      "Una cuota pagada debe tener todos sus importes cubiertos."
    );
  }

  if (
    this.status === "partial" &&
    (totalPaid <= 0 || totalPaid >= scheduledTotal)
  ) {
    this.invalidate(
      "status",
      "Una cuota parcial debe tener un pago mayor que cero y menor al total."
    );
  }

  if (this.status === "pending" && totalPaid !== 0) {
    this.invalidate(
      "status",
      "Una cuota pendiente no puede tener importes pagados."
    );
  }
});

// Evita duplicar el número de cuota dentro de una versión del cronograma.
loanScheduleSchema.index(
  {
    workspaceId: 1,
    loanId: 1,
    scheduleVersion: 1,
    installmentNumber: 1,
  },
  {
    unique: true,
  }
);

// Consultar vencimientos de un workspace.
loanScheduleSchema.index({
  workspaceId: 1,
  dueDate: 1,
  status: 1,
});

// Consultar cronograma de un préstamo y su versión vigente.
loanScheduleSchema.index({
  loanId: 1,
  scheduleVersion: 1,
  dueDate: 1,
});

// Consultar cuotas pendientes de un préstamo.
loanScheduleSchema.index({
  workspaceId: 1,
  loanId: 1,
  status: 1,
});

export type LoanScheduleDocument = InferSchemaType<
  typeof loanScheduleSchema
>;

export type LoanSchedule = LoanScheduleDocument & {
  _id: Types.ObjectId;
};

const LoanScheduleModel =
  models.LoanSchedule ??
  model("LoanSchedule", loanScheduleSchema);

export default LoanScheduleModel;
