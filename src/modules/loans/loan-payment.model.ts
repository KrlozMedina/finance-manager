
import {
  InferSchemaType,
  Schema,
  Types,
  model,
  models,
} from "mongoose";

const loanPaymentAllocationSchema = new Schema(
  {
    // installment: pago aplicado a una cuota del cronograma.
    // principal_prepayment: abono extraordinario directo a capital.
    allocationType: {
      type: String,
      enum: ["installment", "principal_prepayment", "manual"],
      required: true,
      default: "installment",
    },

    // Obligatorio para cuotas; null para abonos extraordinarios y pagos manuales.
    scheduleId: {
      type: Schema.Types.ObjectId,
      ref: "LoanSchedule",
      default: null,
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
        message: "Los otros cargos deben ser un entero seguro.",
      },
    },

    // Categorías contables independientes por asignación.
    interestCategoryId: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      default: null,
    },

    otherChargesCategoryId: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      default: null,
    },
  },
  {
    _id: false,
  }
);

const loanPaymentSchema = new Schema(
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

    transactionId: {
      type: Schema.Types.ObjectId,
      ref: "Transaction",
      required: true,
      unique: true,
    },

    allocations: {
      type: [loanPaymentAllocationSchema],
      required: true,
      validate: {
        validator: (allocations: unknown[]) =>
          Array.isArray(allocations) && allocations.length > 0,
        message: "El pago debe tener al menos una asignación.",
      },
    },

    paymentDate: {
      type: Date,
      required: true,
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
    collection: "loanPayments",
  }
);

loanPaymentSchema.pre("validate", function () {
  if (!this.allocations?.length) return;

  const installmentScheduleIds = this.allocations
    .filter((allocation) => allocation.allocationType === "installment")
    .map((allocation) => allocation.scheduleId?.toString())
    .filter((id): id is string => Boolean(id));

  if (new Set(installmentScheduleIds).size !== installmentScheduleIds.length) {
    this.invalidate(
      "allocations",
      "No puedes asignar dos veces el mismo pago a una cuota."
    );
  }

  for (const allocation of this.allocations) {
    const total =
      allocation.principalMinor +
      allocation.interestMinor +
      allocation.otherChargesMinor;

    if (
      !Number.isSafeInteger(total) ||
      total <= 0 ||
      !Number.isSafeInteger(allocation.principalMinor) ||
      !Number.isSafeInteger(allocation.interestMinor) ||
      !Number.isSafeInteger(allocation.otherChargesMinor) ||
      allocation.principalMinor < 0 ||
      allocation.interestMinor < 0 ||
      allocation.otherChargesMinor < 0
    ) {
      this.invalidate(
        "allocations",
        "Cada asignación debe tener importes enteros no negativos y un total mayor que cero."
      );
      break;
    }

    if (
      allocation.allocationType === "installment" &&
      !allocation.scheduleId
    ) {
      this.invalidate(
        "allocations",
        "Una asignación de cuota debe indicar su cuota del cronograma."
      );
      break;
    }

    if (
      allocation.interestMinor > 0 &&
      !allocation.interestCategoryId
    ) {
      this.invalidate(
        "allocations",
        "Debes asignar una categoría a los intereses."
      );
      break;
    }

    if (
      allocation.interestMinor === 0 &&
      allocation.interestCategoryId
    ) {
      this.invalidate(
        "allocations",
        "No puedes asignar una categoría de intereses cuando el importe es cero."
      );
      break;
    }

    if (
      allocation.otherChargesMinor > 0 &&
      !allocation.otherChargesCategoryId
    ) {
      this.invalidate(
        "allocations",
        "Debes asignar una categoría a los otros cargos."
      );
      break;
    }

    if (
      allocation.otherChargesMinor === 0 &&
      allocation.otherChargesCategoryId
    ) {
      this.invalidate(
        "allocations",
        "No puedes asignar una categoría de otros cargos cuando el importe es cero."
      );
      break;
    }

    if (
      allocation.allocationType === "manual" &&
      allocation.scheduleId
    ) {
      this.invalidate(
        "allocations",
        "Un pago manual no puede estar vinculado a una cuota del cronograma."
      );
      break;
    }

    if (
      allocation.allocationType === "principal_prepayment" &&
      (allocation.scheduleId ||
        allocation.principalMinor <= 0 ||
        allocation.interestMinor !== 0 ||
        allocation.otherChargesMinor !== 0 ||
        allocation.interestCategoryId ||
        allocation.otherChargesCategoryId)
    ) {
      this.invalidate(
        "allocations",
        "Un abono extraordinario debe aplicarse únicamente a capital, sin categorías ni vínculo a una cuota."
      );
      break;
    }
  }
});

loanPaymentSchema.index({
  workspaceId: 1,
  loanId: 1,
  paymentDate: -1,
});

loanPaymentSchema.index({
  workspaceId: 1,
  "allocations.scheduleId": 1,
});

export type LoanPaymentDocument = InferSchemaType<
  typeof loanPaymentSchema
>;

export type LoanPayment = LoanPaymentDocument & {
  _id: Types.ObjectId;
};

const LoanPaymentModel =
  models.LoanPayment ??
  model("LoanPayment", loanPaymentSchema);

export default LoanPaymentModel;
