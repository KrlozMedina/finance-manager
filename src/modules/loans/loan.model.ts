import {
  InferSchemaType,
  Schema,
  model,
  models,
} from "mongoose";

/**
 * Devuelve la fecha calendario correspondiente a una fecha/hora en Colombia.
 * Las fechas de cuotas y vencimientos se validan por día, no por hora UTC.
 */
function getBogotaDateKey(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);

  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );

  return `${values.year}-${values.month}-${values.day}`;
}

function isBogotaCalendarDateBefore(left: Date, right: Date): boolean {
  return getBogotaDateKey(left) < getBogotaDateKey(right);
}

const loanSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },

    // payable: deuda que el workspace debe.
    // receivable: dinero que el workspace prestó y debe recuperar.
    type: {
      type: String,
      enum: ["payable", "receivable"],
      required: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },

    counterparty: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },

    // Identifica si el préstamo se está desembolsando ahora
    // o si ya existía y se está registrando su saldo pendiente.
    origin: {
      type: String,
      enum: ["new_disbursement", "existing_balance"],
      required: true,
      default: "existing_balance",
    },

    // Cuenta de pasivo (payable) o cuenta por cobrar (receivable).
    accountId: {
      type: Schema.Types.ObjectId,
      ref: "Account",
      required: true,
    },

    // Cuenta bancaria/caja que recibe el desembolso.
    // Solo se utiliza cuando origin === "new_disbursement".
    disbursementAccountId: {
      type: Schema.Types.ObjectId,
      ref: "Account",
      default: null,
    },

    principalMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "El capital inicial debe ser un entero seguro.",
      },
    },

    // Otros cargos contractuales aplicables a cada cuota del préstamo.
    // No incluye cargos extraordinarios registrados al realizar un pago.
    otherChargesMinor: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "Los otros cargos por cuota deben ser un entero seguro.",
      },
    },

    // Campo de compatibilidad/proyección. El saldo contable definitivo
    // debe obtenerse del Ledger, no modificarse independientemente.
    outstandingPrincipalMinor: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "El capital pendiente debe ser un entero seguro.",
      },
    },

    currency: {
      type: String,
      required: true,
      uppercase: true,
      match: /^[A-Z]{3}$/,
    },

    // Porcentaje expresado como tasa efectiva anual.
    // Ejemplo: "18.5" representa 18.5 % E.A.
    interestRate: {
      type: String,
      required: true,
      default: "0",
      match: /^(?:0|[1-9]\d*)(?:\.\d+)?$/,
    },

    interestRateType: {
      type: String,
      enum: ["effective_annual"],
      required: true,
      default: "effective_annual",
    },

    amortizationMethod: {
      type: String,
      enum: ["french", "variable_principal"],
      required: true,
      default: "french",
    },

    paymentFrequency: {
      type: String,
      enum: ["weekly", "biweekly", "monthly", "quarterly"],
      required: true,
      default: "monthly",
    },

    // Número total de cuotas pactadas. Se permite null para registrar
    // créditos existentes cuyo plazo restante aún no se conoce.
    installmentCount: {
      type: Number,
      min: 1,
      default: null,
      validate: {
        validator: (value: number | null) =>
          value === null || Number.isSafeInteger(value),
        message: "El número de cuotas debe ser un entero positivo.",
      },
    },

    // Identifica explícitamente la versión vigente del cronograma.
    // Las versiones anteriores se conservan para mantener el historial.
    currentScheduleVersion: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "La versión del cronograma debe ser un entero positivo.",
      },
    },

    startDate: {
      type: Date,
      required: true,
    },

    firstPaymentDate: {
      type: Date,
      default: null,
    },

    // Fecha final contractual, si se conoce.
    dueDate: {
      type: Date,
      default: null,
    },

    status: {
      type: String,
      enum: ["active", "paid", "cancelled"],
      default: "active",
      required: true,
    },

    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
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
    collection: "loans",
  }
);

loanSchema.pre("validate", function () {
  if (
    !Number.isSafeInteger(this.currentScheduleVersion) ||
    this.currentScheduleVersion < 1
  ) {
    this.invalidate(
      "currentScheduleVersion",
      "La versión vigente del cronograma debe ser un entero positivo."
    );
  }

  if (
    Number.isSafeInteger(this.principalMinor) &&
    Number.isSafeInteger(this.outstandingPrincipalMinor) &&
    this.outstandingPrincipalMinor > this.principalMinor
  ) {
    this.invalidate(
      "outstandingPrincipalMinor",
      "El capital pendiente no puede superar el capital inicial."
    );
  }

  if (
    this.dueDate &&
    isBogotaCalendarDateBefore(this.dueDate, this.startDate)
  ) {
    this.invalidate(
      "dueDate",
      "La fecha de vencimiento no puede ser anterior a la fecha de inicio."
    );
  }

  if (
    this.firstPaymentDate &&
    isBogotaCalendarDateBefore(this.firstPaymentDate, this.startDate)
  ) {
    this.invalidate(
      "firstPaymentDate",
      "La primera fecha de pago no puede ser anterior al inicio del préstamo."
    );
  }

  if (
    this.dueDate &&
    this.firstPaymentDate &&
    isBogotaCalendarDateBefore(this.dueDate, this.firstPaymentDate)
  ) {
    this.invalidate(
      "dueDate",
      "El vencimiento no puede ser anterior a la primera cuota."
    );
  }

  if (
    this.status === "paid" &&
    this.outstandingPrincipalMinor !== 0
  ) {
    this.invalidate(
      "status",
      "Un préstamo pagado debe tener capital pendiente igual a cero."
    );
  }

  if (
    this.origin === "new_disbursement" &&
    !this.disbursementAccountId
  ) {
    this.invalidate(
      "disbursementAccountId",
      "Un préstamo nuevo debe indicar la cuenta que recibe el desembolso."
    );
  }

  if (
    this.origin === "existing_balance" &&
    this.disbursementAccountId
  ) {
    this.invalidate(
      "disbursementAccountId",
      "Un préstamo existente no debe generar un nuevo desembolso."
    );
  }
});

// Consultar préstamos por estado.
loanSchema.index({
  workspaceId: 1,
  status: 1,
});

// Consultar préstamos por tipo.
loanSchema.index({
  workspaceId: 1,
  type: 1,
});

// Consultar préstamos asociados a una cuenta.
loanSchema.index({
  workspaceId: 1,
  accountId: 1,
});

// Consultar préstamos que reciben desembolsos desde una cuenta.
loanSchema.index({
  workspaceId: 1,
  disbursementAccountId: 1,
});

export type Loan = InferSchemaType<typeof loanSchema>;

export const LoanModel =
  models.Loan ?? model("Loan", loanSchema);
