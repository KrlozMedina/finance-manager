
import mongoose, { type ClientSession } from "mongoose";

import { BudgetModel } from "./budget.model";
import { CategoryModel } from "@/modules/categories/category.model";
import { WorkspaceModel } from "@/modules/workspaces/workspace.model";
import { LoanModel } from "@/modules/loans/loan.model";
import LoanScheduleModel from "@/modules/loans/loan-schedule.model";

type LoanType = "payable" | "receivable";

interface SyncLoanBudgetsInput {
  workspaceId: string | mongoose.Types.ObjectId;
  loanType: LoanType;
  session: ClientSession;
}

interface ReservedCategoryDefinition {
  key: string;
  type: "expense" | "income";
  loanType: LoanType;
}

const RESERVED_CATEGORIES: Record<
  LoanType,
  ReservedCategoryDefinition
> = {
  payable: {
    key: "financial_obligations",
    type: "expense",
    loanType: "payable",
  },
  receivable: {
    key: "loans_receivable",
    type: "income",
    loanType: "receivable",
  },
};

function getPeriod(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );

  return `${values.year}-${values.month}`;
}

function getCurrentPeriod(timezone: string): string {
  return getPeriod(new Date(), timezone);
}

function assertSafeAmount(amount: number, label: string): void {
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new Error(
      `El importe calculado para ${label} no es un entero seguro.`,
    );
  }
}

/**
 * Sincroniza los presupuestos automáticos de préstamos de un workspace.
 *
 * - El límite es la suma de los importes originales de las cuotas.
 * - Solo considera préstamos activos y cronogramas vigentes.
 * - Incluye cuotas pending, partial y paid para conservar el importe
 *   originalmente programado, incluso después de registrar un pago.
 * - Excluye cuotas canceladas y versiones antiguas del cronograma.
 * - Conserva presupuestos históricos.
 * - No sobrescribe presupuestos manuales.
 *
 * Debe ejecutarse dentro de la transacción que modifica el préstamo
 * o su cronograma.
 */
export async function syncLoanBudgets({
  workspaceId,
  loanType,
  session,
}: SyncLoanBudgetsInput): Promise<void> {
  const workspaceObjectId =
    typeof workspaceId === "string"
      ? new mongoose.Types.ObjectId(workspaceId)
      : workspaceId;

  const definition = RESERVED_CATEGORIES[loanType];

  const workspace = await WorkspaceModel.findById(workspaceObjectId)
    .select("settings.timezone")
    .session(session)
    .lean();

  if (!workspace) {
    throw new Error("El workspace no existe.");
  }

  const timezone = workspace.settings?.timezone;

  if (!timezone) {
    throw new Error(
      "El workspace no tiene una zona horaria configurada.",
    );
  }

  // Verificar la zona horaria antes de calcular los periodos.
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
  } catch {
    throw new Error("La zona horaria del workspace no es válida.");
  }

  const category = await CategoryModel.findOne({
    workspaceId: workspaceObjectId,
    key: definition.key,
    type: definition.type,
    status: "active",
    parentId: null,
  })
    .session(session)
    .lean();

  if (!category) {
    throw new Error(
      `No existe la categoría reservada ${definition.key}.`,
    );
  }

  const loans = await LoanModel.find({
    workspaceId: workspaceObjectId,
    type: definition.loanType,
    status: "active",
  })
    .select("_id currency currentScheduleVersion createdBy")
    .session(session)
    .lean();

  const loansById = new Map(
    loans.map((loan) => [loan._id.toString(), loan]),
  );

  const loanIds = loans.map((loan) => loan._id);

  const schedules =
    loanIds.length > 0
      ? await LoanScheduleModel.find({
          workspaceId: workspaceObjectId,
          loanId: { $in: loanIds },
          // El límite conserva el importe original de las cuotas pagadas.
          status: { $in: ["pending", "partial", "paid"] },
        })
          .select(
            "loanId scheduleVersion dueDate principalMinor interestMinor otherChargesMinor",
          )
          .session(session)
          .lean()
      : [];

  // Agrupar importes completos por periodo y moneda.
  const totals = new Map<
    string,
    {
      period: string;
      currency: string;
      amountMinor: number;
      createdBy: mongoose.Types.ObjectId;
    }
  >();

  for (const schedule of schedules) {
    const loan = loansById.get(schedule.loanId.toString());

    if (
      !loan ||
      schedule.scheduleVersion !== loan.currentScheduleVersion
    ) {
      continue;
    }

    const period = getPeriod(schedule.dueDate, timezone);
    const currency = loan.currency.toUpperCase();

    const installmentAmount =
      schedule.principalMinor +
      schedule.interestMinor +
      schedule.otherChargesMinor;

    assertSafeAmount(installmentAmount, period);

    const key = `${period}:${currency}`;
    const existing = totals.get(key);

    if (existing) {
      existing.amountMinor += installmentAmount;

      assertSafeAmount(existing.amountMinor, period);
    } else {
      totals.set(key, {
        period,
        currency,
        amountMinor: installmentAmount,
        createdBy: loan.createdBy,
      });
    }
  }

  const categoryId = category._id;
  const currentPeriod = getCurrentPeriod(timezone);

  // Crear o actualizar los presupuestos que tienen cuotas programadas.
  for (const total of totals.values()) {
    const filter = {
      workspaceId: workspaceObjectId,
      categoryId,
      period: total.period,
      currency: total.currency,
    };

    const existingBudget = await BudgetModel.findOne(filter)
      .session(session)
      .lean();

    if (existingBudget && existingBudget.source !== "loan_schedule") {
      throw new Error(
        `Existe un presupuesto manual para ${definition.key} en ${total.period} (${total.currency}). Se requiere resolver el conflicto antes de sincronizar.`,
      );
    }

    await BudgetModel.updateOne(
      filter,
      {
        $set: {
          amountMinor: total.amountMinor,
          timezone,
          status: "active",
          source: "loan_schedule",
        },
        $setOnInsert: {
          workspaceId: workspaceObjectId,
          categoryId,
          period: total.period,
          currency: total.currency,
          createdBy: total.createdBy,
        },
      },
      {
        upsert: true,
        session,
        runValidators: true,
      },
    );
  }

  // Archivar presupuestos automáticos futuros que ya no tengan cuotas.
  // Los periodos históricos y el periodo actual se conservan.
  const scheduledPeriodsByCurrency = new Map<string, Set<string>>();

  for (const total of totals.values()) {
    const periods =
      scheduledPeriodsByCurrency.get(total.currency) ?? new Set();

    periods.add(total.period);
    scheduledPeriodsByCurrency.set(total.currency, periods);
  }

  const automaticBudgets = await BudgetModel.find({
    workspaceId: workspaceObjectId,
    categoryId,
    source: "loan_schedule",
    status: "active",
    period: { $gt: currentPeriod },
  })
    .select("_id period currency")
    .session(session)
    .lean();

  for (const budget of automaticBudgets) {
    const scheduledPeriods = scheduledPeriodsByCurrency.get(
      budget.currency,
    );

    if (scheduledPeriods?.has(budget.period)) {
      continue;
    }

    await BudgetModel.updateOne(
      {
        _id: budget._id,
        workspaceId: workspaceObjectId,
        source: "loan_schedule",
      },
      {
        $set: {
          status: "archived",
        },
      },
      { session },
    );
  }
}
