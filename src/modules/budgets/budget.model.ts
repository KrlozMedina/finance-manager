
import {
  InferSchemaType,
  Schema,
  model,
  models,
} from "mongoose";

const budgetSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },

    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      required: true,
    },

    // Formato YYYY-MM.
    period: {
      type: String,
      required: true,
      match: /^\d{4}-(0[1-9]|1[0-2])$/,
    },

    amountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: (value: number) =>
          Number.isSafeInteger(value),
        message: "El límite del presupuesto debe ser un entero seguro.",
      },
    },

    currency: {
      type: String,
      required: true,
      uppercase: true,
      match: /^[A-Z]{3}$/,
    },

    // Zona horaria del workspace al crear el presupuesto.
    timezone: {
      type: String,
      required: true,
      validate: {
        validator: (value: string) => {
          try {
            new Intl.DateTimeFormat("en-US", {
              timeZone: value,
            });
            return true;
          } catch {
            return false;
          }
        },
        message: "La zona horaria del presupuesto no es válida.",
      },
    },

    status: {
      type: String,
      enum: ["active", "archived"],
      required: true,
      default: "active",
    },

    source: {
      type: String,
      enum: ["manual", "loan_schedule"],
      required: true,
      default: "manual",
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
    collection: "budgets",
  }
);

// Un presupuesto por categoría, periodo y moneda.
budgetSchema.index(
  {
    workspaceId: 1,
    categoryId: 1,
    period: 1,
    currency: 1,
  },
  {
    unique: true,
  }
);

// Consultar presupuestos de un workspace por periodo.
budgetSchema.index({
  workspaceId: 1,
  period: 1,
  status: 1,
});

// Consultar presupuestos asociados a una categoría.
budgetSchema.index({
  workspaceId: 1,
  categoryId: 1,
  status: 1,
});

export type Budget = InferSchemaType<typeof budgetSchema>;

export const BudgetModel =
  models.Budget ?? model("Budget", budgetSchema);
