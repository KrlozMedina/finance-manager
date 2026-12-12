
import mongoose from "mongoose";

import { BudgetModel } from "./budget.model";
import { CategoryModel } from "@/modules/categories/category.model";
import { TransactionModel } from "@/modules/transactions/transaction.model";
import { WorkspaceModel } from "@/modules/workspaces/workspace.model";

import { connectDB } from "@/lib/mongodb/connection";

import type {
  CreateBudgetInput,
  UpdateBudgetInput,
} from "./budget.types";

export class BudgetServiceError extends Error {
  constructor(
    message: string,
    public statusCode: number
  ) {
    super(message);
    this.name = "BudgetServiceError";
  }
}

/**
 * Convierte una fecha/hora de una zona horaria a UTC.
 * No depende de la zona horaria del servidor.
 */
function zonedDateToUtc(
  year: number,
  month: number,
  day: number,
  timezone: string
): Date {
  const target = Date.UTC(year, month - 1, day);

  let result = target;

  for (let i = 0; i < 4; i++) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(result));

    const values = Object.fromEntries(
      parts.map((part) => [part.type, part.value])
    );

    const represented = Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour),
      Number(values.minute),
      Number(values.second)
    );

    const difference = target - represented;

    result += difference;

    if (difference === 0) break;
  }

  return new Date(result);
}

function getPeriodRange(period: string, timezone: string) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);

  if (!match) {
    throw new BudgetServiceError(
      "El periodo debe tener formato YYYY-MM.",
      400
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);

  return {
    start: zonedDateToUtc(year, month, 1, timezone),
    end: zonedDateToUtc(
      month === 12 ? year + 1 : year,
      month === 12 ? 1 : month + 1,
      1,
      timezone
    ),
  };
}

function validateObjectId(value: string, label: string) {
  if (!mongoose.isValidObjectId(value)) {
    throw new BudgetServiceError(
      `El identificador de ${label} no es válido.`,
      400
    );
  }
}

function validateAmount(amountMinor: number) {
  if (
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0
  ) {
    throw new BudgetServiceError(
      "El límite debe ser un entero seguro mayor que cero.",
      400
    );
  }
}

/**
 * Crear presupuesto mensual.
 */
export async function createBudget(input: CreateBudgetInput) {
  const {
    workspaceId,
    userId,
    categoryId,
    period,
    amountMinor,
    currency,
  } = input;

  validateObjectId(workspaceId, "workspace");
  validateObjectId(userId, "usuario");
  validateObjectId(categoryId, "categoría");
  validateAmount(amountMinor);

  if (
    typeof currency !== "string" ||
    !/^[A-Za-z]{3}$/.test(currency)
  ) {
    throw new BudgetServiceError(
      "El código de moneda no es válido.",
      400
    );
  }

  const normalizedCurrency = currency.toUpperCase();

  await connectDB();

  const workspace = await WorkspaceModel.findById(workspaceId)
    .select("settings.timezone")
    .lean();

  if (!workspace) {
    throw new BudgetServiceError(
      "El workspace no existe.",
      404
    );
  }

  const timezone = workspace.settings?.timezone;

  if (!timezone) {
    throw new BudgetServiceError(
      "El workspace no tiene una zona horaria configurada.",
      409
    );
  }

  // Validar periodo y zona horaria.
  getPeriodRange(period, timezone);

  const category = await CategoryModel.findOne({
    _id: categoryId,
    workspaceId,
    type: { $in: ["income", "expense"] },
    status: "active",
  }).lean();

  if (!category) {
    throw new BudgetServiceError(
      "La categoría no existe o no está disponible para presupuestos.",
      404
    );
  }

  try {
    const budget = await BudgetModel.create({
      workspaceId,
      categoryId,
      period,
      amountMinor,
      currency: normalizedCurrency,
      timezone,
      status: "active",
      createdBy: userId,
    });

    return budget;
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 11000
    ) {
      throw new BudgetServiceError(
        "Ya existe un presupuesto para esta categoría, periodo y moneda.",
        409
      );
    }

    throw error;
  }
}

/**
 * Actualizar límite o estado de un presupuesto.
 */
export async function updateBudget(input: UpdateBudgetInput) {
  const {
    workspaceId,
    budgetId,
    amountMinor,
    status,
  } = input;

  validateObjectId(workspaceId, "workspace");
  validateObjectId(budgetId, "presupuesto");

  if (
    amountMinor === undefined &&
    status === undefined
  ) {
    throw new BudgetServiceError(
      "No se proporcionaron campos para actualizar.",
      400
    );
  }

  if (amountMinor !== undefined) {
    validateAmount(amountMinor);
  }

  if (
    status !== undefined &&
    status !== "active" &&
    status !== "archived"
  ) {
    throw new BudgetServiceError(
      "El estado del presupuesto no es válido.",
      400
    );
  }

  await connectDB();

  const update: Record<string, unknown> = {};

  if (amountMinor !== undefined) {
    update.amountMinor = amountMinor;
  }

  if (status !== undefined) {
    update.status = status;
  }

  const budget = await BudgetModel.findOneAndUpdate(
    {
      _id: budgetId,
      workspaceId,
    },
    {
      $set: update,
    },
    {
      new: true,
      runValidators: true,
    }
  );

  if (!budget) {
    throw new BudgetServiceError(
      "El presupuesto no existe.",
      404
    );
  }

  return budget;
}

/**
 * Calcular ejecución de los presupuestos de un periodo.
 *
 * Incluye:
 * - Gastos normales.
 * - Compras e intereses de tarjetas.
 * - Reembolsos.
 * - Comisiones de transferencias.
 *
 * Los importes principales de transferencias y pagos de
 * tarjetas no se contabilizan como gastos.
 */

export async function getBudgetExecutions(
  workspaceId: string,
  period: string,
  includeArchived = false
) {
  validateObjectId(workspaceId, "workspace");

  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
    throw new BudgetServiceError(
      "El periodo debe tener formato YYYY-MM.",
      400
    );
  }

  await connectDB();

  const budgets = await BudgetModel.find({
    workspaceId,
    period,
    ...(includeArchived
      ? { status: { $in: ["active", "archived"] } }
      : { status: "active" }),
  })
    .populate("categoryId", "name icon color parentId type")
    .sort({ createdAt: 1 })
    .lean();

  if (budgets.length === 0) return [];

  const budgetCategoryIds = budgets.map(
    (budget) => budget.categoryId._id
  );

  // Obtener las categorías presupuestadas y sus subcategorías.
  const categories = await CategoryModel.find({
    workspaceId,
    type: { $in: ["income", "expense"] },
    $or: [
      { _id: { $in: budgetCategoryIds } },
      { parentId: { $in: budgetCategoryIds } },
    ],
  })
    .select("_id parentId type")
    .lean();

  const categoriesByParent = new Map<string, string[]>();

  for (const category of categories) {
    if (!category.parentId) continue;

    const parentId = category.parentId.toString();
    const key = `${parentId}:${category.type}`;
    const children = categoriesByParent.get(key) ?? [];

    children.push(category._id.toString());
    categoriesByParent.set(key, children);
  }

  for (const category of categories) {
    if (!category.parentId) continue;

    const parentId = category.parentId.toString();
    const children = categoriesByParent.get(parentId) ?? [];

    children.push(category._id.toString());
    categoriesByParent.set(parentId, children);
  }

  // Calcular el rango horario individual de cada presupuesto.
  const ranges = new Map<
    string,
    { start: Date; end: Date }
  >();

  for (const budget of budgets) {
    ranges.set(
      budget._id.toString(),
      getPeriodRange(budget.period, budget.timezone)
    );
  }

  const minStart = new Date(
    Math.min(
      ...[...ranges.values()].map((range) => range.start.getTime())
    )
  );

  const maxEnd = new Date(
    Math.max(
      ...[...ranges.values()].map((range) => range.end.getTime())
    )
  );

  const categoryIds = categories.map((category) => category._id);

  const executions = await TransactionModel.aggregate([
    {
      $match: {
        workspaceId: new mongoose.Types.ObjectId(workspaceId),
        status: "confirmed",
        deletedAt: null,
        date: {
          $gte: minStart,
          $lt: maxEnd,
        },
      },
    },
    {
      $project: {
        date: 1,
        entries: {
          $concatArrays: [
            // Gastos, compras, intereses y reembolsos.
            {
              $cond: [
                {
                  $in: [
                    "$type",
                    [
                      "expense",
                      "card_purchase",
                      "card_interest",
                      "card_refund",
                      "loan_repayment",
                    ],
                  ],
                },
                {
                  $cond: [
                    {
                      $gt: [
                        {
                          $size: {
                            $ifNull: ["$splits", []],
                          },
                        },
                        0,
                      ],
                    },
                    {
                      $map: {
                        input: "$splits",
                        as: "split",
                        in: {
                          categoryId: "$$split.categoryId",
                          currency: "$currency",
                          amountMinor: {
                            $multiply: [
                              "$$split.amountMinor",
                              {
                                $cond: [
                                  { $eq: ["$type", "card_refund"] },
                                  -1,
                                  1,
                                ],
                              },
                            ],
                          },
                        },
                      },
                    },
                    {
                      $cond: [
                        { $ne: ["$categoryId", null] },
                        [
                          {
                            categoryId: "$categoryId",
                            currency: "$currency",
                            amountMinor: {
                              $multiply: [
                                "$amountMinor",
                                {
                                  $cond: [
                                    { $eq: ["$type", "card_refund"] },
                                    -1,
                                    1,
                                  ],
                                },
                              ],
                            },
                          },
                        ],
                        [],
                      ],
                    },
                  ],
                },
                [],
              ],
            },

            // Ingresos normales.
            {
              $cond: [
                { $eq: ["$type", "income"] },
                {
                  $cond: [
                    {
                      $gt: [
                        {
                          $size: {
                            $ifNull: ["$splits", []],
                          },
                        },
                        0,
                      ],
                    },
                    {
                      $map: {
                        input: "$splits",
                        as: "split",
                        in: {
                          categoryId: "$$split.categoryId",
                          currency: "$currency",
                          amountMinor: "$$split.amountMinor",
                        },
                      },
                    },
                    {
                      $cond: [
                        { $ne: ["$categoryId", null] },
                        [
                          {
                            categoryId: "$categoryId",
                            currency: "$currency",
                            amountMinor: "$amountMinor",
                          },
                        ],
                        [],
                      ],
                    },
                  ],
                },
                [],
              ],
            },

            // Comisiones de transferencias.
            {
              $cond: [
                {
                  $and: [
                    { $eq: ["$type", "transfer"] },
                    { $ne: ["$fee", null] },
                  ],
                },
                [
                  {
                    categoryId: "$fee.categoryId",
                    currency: "$fee.currency",
                    amountMinor: "$fee.amountMinor",
                  },
                ],
                [],
              ],
            },

            // Intereses y otros cargos de préstamos por cobrar.
            // Los préstamos por pagar ya contabilizan la cuota completa
            // mediante categoryId + amountMinor en el bloque de gastos.
            {
              $cond: [
                { $eq: ["$type", "debt_payment"] },
                {
                  $map: {
                    input: {
                      $filter: {
                        input: { $ifNull: ["$accountingEntries", []] },
                        as: "entry",
                        cond: {
                          $and: [
                            { $eq: ["$$entry.type", "income"] },
                            { $gt: ["$$entry.amountMinor", 0] },
                            { $ne: ["$$entry.categoryId", null] },
                          ],
                        },
                      },
                    },
                    as: "entry",
                    in: {
                      categoryId: "$$entry.categoryId",
                      currency: "$currency",
                      amountMinor: "$$entry.amountMinor",
                    },
                  },
                },
                [],
              ],
            },
          ],
        },
      },
    },
    { $unwind: "$entries" },
    {
      $match: {
        "entries.categoryId": { $in: categoryIds },
      },
    },
    {
      $group: {
        _id: {
          categoryId: "$entries.categoryId",
          currency: "$entries.currency",
          date: "$date",
        },
        executedMinor: {
          $sum: "$entries.amountMinor",
        },
      },
    },
  ]);

  return budgets.map((budget) => {
    const budgetId = budget._id.toString();
    const categoryId = budget.categoryId._id.toString();
    const categoryType = budget.categoryId.type;
    const range = ranges.get(budgetId)!;

    const descendantIds = new Set([
      categoryId,
      ...(categoriesByParent.get(
        `${categoryId}:${categoryType}`
      ) ?? []),
    ]);

    const executedMinor = executions.reduce((total, execution) => {
      const transactionDate = execution._id.date as Date;
      const transactionCategoryId =
        execution._id.categoryId.toString();

      if (
        transactionDate < range.start ||
        transactionDate >= range.end ||
        !descendantIds.has(transactionCategoryId) ||
        execution._id.currency !== budget.currency
      ) {
        return total;
      }

      return total + execution.executedMinor;
    }, 0);

    const remainingMinor = budget.amountMinor - executedMinor;

    return {
      budgetId,
      categoryId,
      categoryType,
      period: budget.period,
      amountMinor: budget.amountMinor,
      executedMinor,
      remainingMinor,
      percentage: Number(
        ((executedMinor / budget.amountMinor) * 100).toFixed(2)
      ),
      currency: budget.currency,
      status: budget.status,
    };
  });
}
