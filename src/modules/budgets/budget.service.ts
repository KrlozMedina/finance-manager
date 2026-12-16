
import mongoose from "mongoose";

import { BudgetModel } from "./budget.model";
import { CategoryModel } from "@/modules/categories/category.model";
import { TransactionModel } from "@/modules/transactions/transaction.model";
import { WorkspaceModel } from "@/modules/workspaces/workspace.model";

import { connectDB } from "@/lib/mongodb/connection";
import { LoanModel } from "@/modules/loans/loan.model";
import LoanScheduleModel from "@/modules/loans/loan-schedule.model";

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

/** Valida importes acumulados para evitar pérdida de precisión monetaria. */
function assertSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new BudgetServiceError(
      `El importe calculado para ${label} excede el rango de enteros seguros.`,
      500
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

  if (
    category.key === "financial_obligations" ||
    category.key === "loans_receivable"
  ) {
    throw new BudgetServiceError(
      "Esta categoría tiene un presupuesto administrado automáticamente por los préstamos.",
      409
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

  const existingBudget = await BudgetModel.findOne({
    _id: budgetId,
    workspaceId,
  }).lean();

  if (!existingBudget) {
    throw new BudgetServiceError(
      "El presupuesto no existe.",
      404
    );
  }

  // Los documentos antiguos sin source se consideran manuales.
  if (existingBudget.source === "loan_schedule") {
    throw new BudgetServiceError(
      "Este presupuesto es administrado automáticamente por el cronograma del préstamo.",
      409
    );
  }

  const update: Record<string, unknown> = {};

  if (amountMinor !== undefined) {
    update.amountMinor = amountMinor;
  }

  if (status !== undefined) {
    update.status = status;
  }

  // Evita modificarlo si se convirtió en automático después de la lectura.
  const budget = await BudgetModel.findOneAndUpdate(
    {
      _id: budgetId,
      workspaceId,
      source: { $ne: "loan_schedule" },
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
      "El presupuesto cambió y ya no puede modificarse manualmente.",
      409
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
    .populate("categoryId", "name icon color parentId type key")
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

            // Ingresos normales y cuotas recibidas de préstamos.
            // debt_payment se contabiliza una sola vez por el importe total.
            {
              $cond: [
                { $in: ["$type", ["income", "debt_payment"]] },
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

  // Calcular el saldo pendiente de cuotas de préstamos por pagar y por cobrar.
  // Solo se consideran préstamos activos y la versión vigente del cronograma.
  const loanBudgetDefinitions = [
    {
      key: "financial_obligations",
      categoryType: "expense",
      loanType: "payable",
    },
    {
      key: "loans_receivable",
      categoryType: "income",
      loanType: "receivable",
    },
  ] as const;

  const scheduledByBudget = new Map<string, number>();

  for (const definition of loanBudgetDefinitions) {
    const targetBudgets = budgets.filter(
      (budget) =>
        budget.categoryId.type === definition.categoryType &&
        !budget.categoryId.parentId &&
        budget.categoryId.key === definition.key
    );

    if (targetBudgets.length === 0) continue;

    const loans = await LoanModel.find({
      workspaceId: new mongoose.Types.ObjectId(workspaceId),
      type: definition.loanType,
      status: "active",
    })
      .select("_id currency currentScheduleVersion")
      .lean();

    if (loans.length === 0) continue;

    const loanIds = loans.map((loan) => loan._id);

    const schedules = await LoanScheduleModel.find({
      workspaceId: new mongoose.Types.ObjectId(workspaceId),
      loanId: { $in: loanIds },
      status: { $in: ["pending", "partial"] },
      dueDate: {
        $gte: minStart,
        $lt: maxEnd,
      },
    })
      .select(
        "loanId scheduleVersion dueDate principalMinor interestMinor otherChargesMinor principalPaidMinor interestPaidMinor otherChargesPaidMinor"
      )
      .lean();

    const loansById = new Map(
      loans.map((loan) => [loan._id.toString(), loan])
    );

    for (const budget of targetBudgets) {
      const budgetId = budget._id.toString();
      const range = ranges.get(budgetId)!;

      const scheduledMinor = schedules.reduce((total, schedule) => {
        const loan = loansById.get(schedule.loanId.toString());

        if (
          !loan ||
          schedule.scheduleVersion !== loan.currentScheduleVersion ||
          schedule.dueDate < range.start ||
          schedule.dueDate >= range.end ||
          loan.currency !== budget.currency
        ) {
          return total;
        }

        const pendingPrincipal = Math.max(
          0,
          schedule.principalMinor - (schedule.principalPaidMinor ?? 0)
        );

        const pendingInterest = Math.max(
          0,
          schedule.interestMinor - (schedule.interestPaidMinor ?? 0)
        );

        const pendingCharges = Math.max(
          0,
          schedule.otherChargesMinor - (schedule.otherChargesPaidMinor ?? 0)
        );

        const nextTotal =
          total +
          pendingPrincipal +
          pendingInterest +
          pendingCharges;

        assertSafeInteger(
          nextTotal,
          `cuotas pendientes del presupuesto ${budgetId}`
        );
        return nextTotal;
      }, 0);

      scheduledByBudget.set(budgetId, scheduledMinor);
    }
  }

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

      const nextTotal = total + execution.executedMinor;
      assertSafeInteger(
        nextTotal,
        `ejecución del presupuesto ${budgetId}`
      );
      return nextTotal;
    }, 0);

    const scheduledMinor =
      scheduledByBudget.get(budgetId) ?? 0;

    const committedMinor = executedMinor + scheduledMinor;
    assertSafeInteger(
      committedMinor,
      `importe comprometido del presupuesto ${budgetId}`
    );

    const remainingMinor = budget.amountMinor - committedMinor;
    assertSafeInteger(
      remainingMinor,
      `saldo del presupuesto ${budgetId}`
    );

    return {
      budgetId,
      categoryId,
      categoryType,
      period: budget.period,
      amountMinor: budget.amountMinor,
      source: budget.source ?? "manual",
      executedMinor,
      scheduledMinor,
      remainingMinor,
      // El porcentaje representa únicamente la ejecución real.
      // Las cuotas pendientes se muestran por separado como programadas.
      percentage: Number(
        ((executedMinor / budget.amountMinor) * 100).toFixed(2)
      ),
      currency: budget.currency,
      status: budget.status,
    };
  });
}
