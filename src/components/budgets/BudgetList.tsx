
"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  CalendarDays,
  Copy,
  Pencil,
  RotateCcw,
  TrendingUp,
  Wallet,
} from "lucide-react";

import { useWorkspace } from "@/contexts/WorkspaceProvider";
import CategoryIcon from "@/components/categories/CategoryIcon";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import BudgetForm from "@/components/budgets/BudgetForm";

import type { BudgetExecution } from "@/modules/budgets/budget.types";
import type {
  Category,
  CategoriesResponse,
} from "@/modules/categories/category.types";

import { formatCurrency } from "@/lib/currency/currency";
import styles from "./BudgetList.module.scss";

interface BudgetsResponse {
  success: boolean;
  message?: string;
  data?: BudgetExecution[];
}

interface BudgetItem {
  execution: BudgetExecution;
  category: Category | null;
}

interface RecurringPeriodPreview {
  period: string;
  exists: boolean;
}

interface AccountBalance {
  accountId: string;
  accountName: string;
  type:
    | "bank"
    | "savings"
    | "cash"
    | "digital_wallet"
    | "credit_card"
    | "loan_liability"
    | "loan_receivable";
  currency: string;
  balanceMinor: number;
}

interface AccountBalancesResponse {
  success: boolean;
  message?: string;
  data?: AccountBalance[];
}

interface CurrencyTotals {
  currency: string;
  incomeBudgeted: number;
  expenseBudgeted: number;
  incomeExecuted: number;
  expenseExecuted: number;
  incomeScheduled: number;
  expenseScheduled: number;
  available: number;
}

type BudgetView = "active" | "archived";

function getCurrentPeriod(timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
    }).formatToParts(new Date());

    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;

    if (year && month) {
      return `${year}-${month}`;
    }
  } catch {
    // Se utiliza la fecha local como alternativa.
  }

  const now = new Date();

  return `${now.getFullYear()}-${String(
    now.getMonth() + 1
  ).padStart(2, "0")}`;
}

function flattenCategories(categories: Category[]): Category[] {
  return categories.flatMap((category) => [
    category,
    ...category.children,
  ]);
}

function formatPeriod(period: string): string {
  const [year, month] = period.split("-");

  return new Intl.DateTimeFormat("es-CO", {
    month: "long",
    year: "numeric",
  }).format(new Date(Number(year), Number(month) - 1, 1));
}

export default function BudgetList() {
  const { activeWorkspace, isLoading: isWorkspaceLoading } = useWorkspace();

  const workspaceId = activeWorkspace?.id;
  const timezone =
    activeWorkspace?.settings.timezone ?? "America/Bogota";

  const [periodSelection, setPeriodSelection] = useState(() => ({
    workspaceId: workspaceId ?? "",
    value: getCurrentPeriod(timezone),
  }));

  const period =
    periodSelection.workspaceId === (workspaceId ?? "")
      ? periodSelection.value
      : getCurrentPeriod(timezone);

  const [budgets, setBudgets] = useState<BudgetExecution[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [accountBalances, setAccountBalances] = useState<AccountBalance[]>([]);
  const [balancesError, setBalancesError] = useState("");
  const [balancesLoading, setBalancesLoading] = useState(true);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editingBudget, setEditingBudget] =
    useState<BudgetExecution | null>(null);
  const [duplicatingBudget, setDuplicatingBudget] =
    useState<BudgetExecution | null>(null);
  const [recurringBudget, setRecurringBudget] =
    useState<BudgetExecution | null>(null);
  const [recurringMonths, setRecurringMonths] = useState(3);
  const [recurringPreview, setRecurringPreview] =
    useState<RecurringPeriodPreview[]>([]);
  const [recurringLoading, setRecurringLoading] = useState(false);
  const [recurringError, setRecurringError] = useState("");

  const [view, setView] = useState<BudgetView>("active");
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  useEffect(() => {
    if (isWorkspaceLoading || !workspaceId) return;

    const controller = new AbortController();

    async function loadBudgets() {
      try {
        setLoading(true);
        setError("");

        setBalancesLoading(true);
        setBalancesError("");

        const [budgetResponse, categoryResponse, balancesResponse] = await Promise.all([
          fetch(
            `/api/v1/budgets?period=${encodeURIComponent(period)}&includeArchived=true`,
            {
              method: "GET",
              credentials: "include",
              cache: "no-store",
              signal: controller.signal,
            }
          ),

          fetch("/api/v1/categories?includeArchived=false", {
            method: "GET",
            credentials: "include",
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/api/v1/accounts/balances", {
            method: "GET",
            credentials: "include",
            cache: "no-store",
            signal: controller.signal,
          }),
        ]);

        const [budgetResult, categoryResult, balancesResult]: [
          BudgetsResponse,
          CategoriesResponse,
          AccountBalancesResponse,
        ] = await Promise.all([
          budgetResponse.json(),
          categoryResponse.json(),
          balancesResponse.json(),
        ]);

        if (
          !budgetResponse.ok ||
          !budgetResult.success ||
          !budgetResult.data
        ) {
          throw new Error(
            budgetResult.message ||
              "No fue posible consultar los presupuestos."
          );
        }

        if (
          !categoryResponse.ok ||
          !categoryResult.success ||
          !categoryResult.data
        ) {
          throw new Error(
            categoryResult.message ||
              "No fue posible consultar las categorías."
          );
        }

        setBudgets(budgetResult.data);
        setCategories([
          ...categoryResult.data.income,
          ...categoryResult.data.expense,
        ]);

        if (
          balancesResponse.ok &&
          balancesResult.success &&
          balancesResult.data
        ) {
          setAccountBalances(balancesResult.data);
        } else {
          setAccountBalances([]);
          setBalancesError(
            balancesResult.message ||
              "No fue posible consultar el dinero disponible."
          );
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }

        setError(
          err instanceof Error
            ? err.message
            : "Ocurrió un error inesperado."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setBalancesLoading(false);
        }
      }
    }

    void loadBudgets();

    return () => controller.abort();
  }, [workspaceId, isWorkspaceLoading, period, reloadKey]);

  const categoryMap = useMemo(() => {
    return new Map(
      flattenCategories(categories).map((category) => [
        category.id,
        category,
      ])
    );
  }, [categories]);

  const summaryByCurrency = useMemo(() => {
    const totals = new Map<string, CurrencyTotals>();
    const activeBudgets = budgets.filter((budget) => budget.status === "active");

    // Un presupuesto padre ya incluye la ejecución directa y la de sus subcategorías.
    // Si existe, no sumamos también los presupuestos de sus hijos.
    const budgetedCategoryIds = new Set(
      activeBudgets.map((budget) => budget.categoryId)
    );

    const isCoveredByParentBudget = (categoryId: string) => {
      let current = categoryMap.get(categoryId);

      while (current?.parentId) {
        if (budgetedCategoryIds.has(current.parentId)) return true;
        current = categoryMap.get(current.parentId);
      }

      return false;
    };

    const getTotals = (currency: string) => {
      let item = totals.get(currency);

      if (!item) {
        item = {
          currency,
          incomeBudgeted: 0,
          expenseBudgeted: 0,
          incomeExecuted: 0,
          expenseExecuted: 0,
          incomeScheduled: 0,
          expenseScheduled: 0,
          available: 0,
        };
        totals.set(currency, item);
      }

      return item;
    };

    activeBudgets.forEach((budget) => {
      if (isCoveredByParentBudget(budget.categoryId)) return;

      const item = getTotals(budget.currency);

      if (budget.categoryType === "income") {
        item.incomeBudgeted += budget.amountMinor;
        item.incomeExecuted += budget.executedMinor;
        item.incomeScheduled += budget.scheduledMinor ?? 0;
      } else {
        item.expenseBudgeted += budget.amountMinor;
        item.expenseExecuted += budget.executedMinor;
        item.expenseScheduled += budget.scheduledMinor ?? 0;
      }
    });

    const availableTypes = new Set([
      "bank",
      "savings",
      "cash",
      "digital_wallet",
    ]);

    accountBalances.forEach((account) => {
      if (!availableTypes.has(account.type)) return;

      getTotals(account.currency).available += account.balanceMinor;
    });

    return Array.from(totals.values()).sort((a, b) =>
      a.currency.localeCompare(b.currency)
    );
  }, [budgets, categoryMap, accountBalances]);

  const budgetItems: BudgetItem[] = useMemo(
    () =>
      budgets
        .filter((budget) => budget.status === view)
        .map((execution) => ({
          execution,
          category: categoryMap.get(execution.categoryId) ?? null,
        })),
    [budgets, categoryMap, view]
  );

  const activeCount = budgets.filter(
    (budget) => budget.status === "active"
  ).length;

  const archivedCount = budgets.filter(
    (budget) => budget.status === "archived"
  ).length;

  const refreshBudgets = () => {
    setReloadKey((current) => current + 1);
  };

  const closeModal = () => {
    setCreateModalOpen(false);
    setEditingBudget(null);
    setDuplicatingBudget(null);
    setRecurringBudget(null);
    setRecurringPreview([]);
    setRecurringError("");
  };

  const handleSuccess = () => {
    closeModal();
    refreshBudgets();
  };

  const handleDuplicate = (budget: BudgetExecution) => {
    setCreateModalOpen(false);
    setEditingBudget(null);
    setDuplicatingBudget(budget);
  };

  const getNextPeriods = (startPeriod: string, count: number): string[] => {
    const [year, month] = startPeriod.split("-").map(Number);
    return Array.from({ length: count }, (_, index) => {
      const date = new Date(Date.UTC(year, month - 1 + index + 1, 1));
      return `${date.getUTCFullYear()}-${String(
        date.getUTCMonth() + 1
      ).padStart(2, "0")}`;
    });
  };

  const handlePreviewRecurring = async () => {
    if (!recurringBudget) return;

    try {
      setRecurringLoading(true);
      setRecurringError("");
      setRecurringPreview([]);

      const periods = getNextPeriods(recurringBudget.period, recurringMonths);
      const preview = await Promise.all(
        periods.map(async (targetPeriod) => {
          const response = await fetch(
            `/api/v1/budgets?period=${encodeURIComponent(
              targetPeriod
            )}&includeArchived=true`,
            {
              method: "GET",
              credentials: "include",
              cache: "no-store",
            }
          );
          const result: BudgetsResponse = await response.json();

          if (!response.ok || !result.success || !result.data) {
            throw new Error(
              result.message ||
                `No fue posible consultar el periodo ${targetPeriod}.`
            );
          }

          const exists = result.data.some(
            (item) =>
              item.categoryId === recurringBudget.categoryId &&
              item.currency === recurringBudget.currency
          );

          return { period: targetPeriod, exists };
        })
      );

      setRecurringPreview(preview);
    } catch (err) {
      setRecurringError(
        err instanceof Error
          ? err.message
          : "No fue posible generar la vista previa."
      );
    } finally {
      setRecurringLoading(false);
    }
  };

  const handleConfirmRecurring = async () => {
    if (!recurringBudget || recurringPreview.length === 0) return;

    const periodsToCreate = recurringPreview.filter((item) => !item.exists);
    if (periodsToCreate.length === 0) {
      setRecurringError("Todos los periodos ya tienen este presupuesto.");
      return;
    }

    try {
      setRecurringLoading(true);
      setRecurringError("");

      let created = 0;
      for (const item of periodsToCreate) {
        const response = await fetch("/api/v1/budgets", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            categoryId: recurringBudget.categoryId,
            period: item.period,
            amountMinor: recurringBudget.amountMinor,
            currency: recurringBudget.currency,
          }),
        });

        const result = await response.json();
        if (!response.ok || !result.success) {
          throw new Error(
            result.message ||
              `No fue posible crear el presupuesto de ${item.period}. Se crearon ${created} de ${periodsToCreate.length}.`
          );
        }
        created += 1;
      }

      closeModal();
      refreshBudgets();
    } catch (err) {
      setRecurringError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error al generar los presupuestos."
      );
      // Actualiza la vista previa para reflejar los periodos que ya pudieron crearse.
      setRecurringPreview([]);
    } finally {
      setRecurringLoading(false);
    }
  };

  const openRecurringModal = (budget: BudgetExecution) => {
    setRecurringBudget(budget);
    setRecurringMonths(3);
    setRecurringPreview([]);
    setRecurringError("");
  };

  async function handleArchive(budget: BudgetExecution) {
    const confirmed = window.confirm(
      "¿Estás seguro de que deseas archivar este presupuesto? Podrás reactivarlo después."
    );

    if (!confirmed) return;

    try {
      setActionLoading(budget.budgetId);
      setError("");

      const response = await fetch(
        `/api/v1/budgets/${budget.budgetId}`,
        {
          method: "DELETE",
          credentials: "include",
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "No se pudo archivar el presupuesto."
        );
      }

      refreshBudgets();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error inesperado."
      );
    } finally {
      setActionLoading(null);
    }
  }

  async function handleRestore(budget: BudgetExecution) {
    const confirmed = window.confirm(
      "¿Deseas reactivar este presupuesto?"
    );

    if (!confirmed) return;

    try {
      setActionLoading(budget.budgetId);
      setError("");

      const response = await fetch(
        `/api/v1/budgets/${budget.budgetId}`,
        {
          method: "PATCH",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            status: "active",
          }),
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "No se pudo reactivar el presupuesto."
        );
      }

      setView("active");
      refreshBudgets();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error inesperado."
      );
    } finally {
      setActionLoading(null);
    }
  }

  if (isWorkspaceLoading) {
    return (
      <section className={styles.container}>
        <div className={styles.state} role="status">
          Cargando workspace...
        </div>
      </section>
    );
  }

  if (!workspaceId) {
    return (
      <section className={styles.container}>
        <div className={styles.state}>
          No hay un workspace activo.
        </div>
      </section>
    );
  }

  return (
    <section className={styles.container}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Finanzas</p>
          <h1>Presupuestos</h1>

          <p className={styles.subtitle}>
            Planifica tus ingresos y controla tus gastos mediante presupuestos mensuales.
          </p>
        </div>

        <Button
          type="button"
          variant="primary"
          onClick={() => setCreateModalOpen(true)}
          leftIcon={<span aria-hidden="true">＋</span>}
        >
          Nuevo presupuesto
        </Button>
      </header>

      <div className={styles.toolbar}>
        <div className={styles.periodLabel}>
          <CalendarDays size={19} aria-hidden="true" />
          <span>Periodo</span>
        </div>

        <input
          className={styles.periodInput}
          type="month"
          value={period}
          onChange={(event) =>
            setPeriodSelection({
              workspaceId: workspaceId ?? "",
              value: event.target.value,
            })
          }
          aria-label="Seleccionar periodo"
        />
      </div>

      <div className={styles.periodHeading}>
        <h2>{formatPeriod(period)}</h2>

        <span>
          {budgets.length}{" "}
          {budgets.length === 1 ? "presupuesto" : "presupuestos"}
        </span>
      </div>

      <section className={styles.summarySection} aria-label="Resumen financiero del periodo">
        <div className={styles.summaryHeader}>
          <div>
            <h2>Resumen del periodo</h2>
            <p>Planificación, ejecución y dinero disponible actual.</p>
          </div>
        </div>

        {loading ? (
          <div className={styles.summaryState}>Calculando resumen...</div>
        ) : summaryByCurrency.length === 0 ? (
          <div className={styles.summaryState}>
            Aún no hay presupuestos ni saldos para mostrar.
          </div>
        ) : (
          <div className={styles.summaryGrid}>
            {summaryByCurrency.map((item) => {
              const projectedBalance =
                item.incomeBudgeted - item.expenseBudgeted;
              const executedBalance =
                item.incomeExecuted - item.expenseExecuted;

              return (
                <article className={styles.summaryCurrency} key={item.currency}>
                  <h3>{item.currency}</h3>

                  <section className={styles.summaryGroup}>
                    <h4>Planificación del periodo</h4>
                    <div className={styles.summaryMetrics}>
                      <div className={styles.summaryMetric}>
                        <span>Ingresos planificados</span>
                        <strong className={styles.positive}>
                          {formatCurrency(item.incomeBudgeted, item.currency)}
                        </strong>
                      </div>

                      <div className={styles.summaryMetric}>
                        <span>Gastos planificados</span>
                        <strong>
                          {formatCurrency(item.expenseBudgeted, item.currency)}
                        </strong>
                      </div>
                    </div>

                    <div className={`${styles.summaryHighlight} ${
                      projectedBalance < 0 ? styles.negativeHighlight : ""
                    }`}>
                      <span>Resultado proyectado</span>
                      <strong className={
                        projectedBalance < 0 ? styles.negative : styles.positive
                      }>
                        {formatCurrency(projectedBalance, item.currency)}
                      </strong>
                    </div>
                  </section>

                  <section className={styles.summaryGroup}>
                    <h4>Movimientos realizados</h4>
                    <div className={styles.summaryMetrics}>
                      <div className={styles.summaryMetric}>
                        <span>Ingresos recibidos</span>
                        <strong className={styles.positive}>
                          {formatCurrency(item.incomeExecuted, item.currency)}
                        </strong>
                      </div>

                      <div className={styles.summaryMetric}>
                        <span>Gastos pagados</span>
                        <strong>
                          {formatCurrency(item.expenseExecuted, item.currency)}
                        </strong>
                      </div>
                    </div>

                    <div className={styles.summaryInlineBalance}>
                      <span>Balance ejecutado</span>
                      <strong className={
                        executedBalance < 0 ? styles.negative : styles.positive
                      }>
                        {formatCurrency(executedBalance, item.currency)}
                      </strong>
                    </div>
                  </section>

                  <section className={styles.summaryLiquidity}>
                    <span>Dinero disponible ahora</span>
                    <strong>
                      {formatCurrency(item.available, item.currency)}
                    </strong>
                  </section>
                </article>
              );
            })}
          </div>
        )}

        {balancesLoading ? (
          <p className={styles.summaryNote}>Consultando saldos de cuentas...</p>
        ) : balancesError ? (
          <p className={styles.summaryWarning} role="status">{balancesError}</p>
        ) : (
          <p className={styles.summaryNote}>
            El dinero disponible corresponde al saldo actual de cuentas bancarias,
            ahorros, efectivo y billeteras digitales; no al cierre histórico del periodo.
          </p>
        )}
      </section>

      <div className={styles.viewTabs}>
        <button
          type="button"
          className={view === "active" ? styles.activeTab : ""}
          onClick={() => setView("active")}
        >
          Activos
          <span>{activeCount}</span>
        </button>

        <button
          type="button"
          className={view === "archived" ? styles.activeTab : ""}
          onClick={() => setView("archived")}
        >
          Archivados
          <span>{archivedCount}</span>
        </button>
      </div>

      {error ? (
        <div className={styles.error} role="alert">
          <p>{error}</p>

          <Button type="button" onClick={refreshBudgets}>
            Reintentar
          </Button>
        </div>
      ) : loading ? (
        <div className={styles.state} role="status">
          Consultando presupuestos...
        </div>
      ) : budgetItems.length === 0 ? (
        <div className={styles.empty}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <Wallet size={27} />
          </span>

          <h2>
            {view === "active"
              ? "No hay presupuestos activos"
              : "No hay presupuestos archivados"}
          </h2>

          <p>
            {view === "active"
              ? "Cuando registres un presupuesto, podrás consultar aquí su ejecución y el dinero disponible."
              : "Los presupuestos que archives aparecerán aquí y podrás reactivarlos cuando lo necesites."}
          </p>

          {view === "active" && (
            <Button
              type="button"
              variant="primary"
              onClick={() => setCreateModalOpen(true)}
            >
              Crear primer presupuesto
            </Button>
          )}
        </div>
      ) : (
        <div className={styles.grid}>
          {budgetItems.map(({ execution, category }) => {
            const isIncome = execution.categoryType === "income";
            const isArchived = execution.status === "archived";
            const isActionLoading = actionLoading === execution.budgetId;
            const isExceeded = !isIncome && execution.remainingMinor < 0;
            const isGoalExceeded = isIncome && execution.remainingMinor < 0;

            const progress = Math.max(
              0,
              Math.min(execution.percentage, 100)
            );

            return (
              <article
                className={`${styles.budgetCard} ${
                  isArchived ? styles.archivedCard : ""
                }`}
                key={execution.budgetId}
              >
                <div className={styles.cardHeader}>
                  <div className={styles.categoryInfo}>
                    <span
                      className={styles.categoryIcon}
                      style={{
                        backgroundColor: category
                          ? `${category.color}20`
                          : undefined,
                        color: category?.color,
                      }}
                    >
                      {category ? (
                        <CategoryIcon
                          name={category.icon}
                          color={category.color}
                          size={21}
                        />
                      ) : (
                        <Wallet size={21} />
                      )}
                    </span>

                    <div>
                      <h3>
                        {category?.name ?? "Categoría no disponible"}
                      </h3>

                      <span className={styles.categoryLabel}>
                        {isIncome ? "Presupuesto de ingresos" : "Presupuesto de gastos"}
                      </span>
                    </div>
                  </div>

                  <span
                    className={
                      isArchived
                        ? styles.archivedBadge
                        : isExceeded
                          ? styles.exceededBadge
                          : styles.statusBadge
                    }
                  >
                    {isArchived
                      ? "Archivado"
                      : isIncome
                        ? isGoalExceeded
                          ? "Objetivo superado"
                          : "Progreso de ingreso"
                        : isExceeded
                          ? "Excedido"
                          : "En control"}
                  </span>
                </div>

                <div className={styles.amountSection}>
                  <span className={styles.amountLabel}>
                    {isIncome ? "Ingresado" : "Ejecutado"}
                  </span>

                  <strong className={styles.spentAmount}>
                    {formatCurrency(
                      execution.executedMinor,
                      execution.currency
                    )}
                  </strong>

                  <span className={styles.budgetAmount}>
                    de{" "}
                    {formatCurrency(
                      execution.amountMinor,
                      execution.currency
                    )}
                  </span>

                  {execution.scheduledMinor > 0 && (
                    <span className={styles.scheduledAmount}>
                      {isIncome ? "Por cobrar: " : "Programado: "}
                      {formatCurrency(
                        execution.scheduledMinor,
                        execution.currency
                      )}
                    </span>
                  )}
                </div>

                <div
                  className={styles.progressTrack}
                  role="progressbar"
                  aria-label={`Ejecución del presupuesto de ${
                    category?.name ?? "categoría"
                  }`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.min(
                    100,
                    Math.max(0, execution.percentage)
                  )}
                >
                  <div
                    className={`${styles.progressBar} ${
                      isExceeded ? styles.progressExceeded : ""
                    }`}
                    style={{ width: `${progress}%` }}
                  />
                </div>

                <div className={styles.cardFooter}>
                  <div>
                    <span className={styles.footerLabel}>
                      <TrendingUp size={15} />
                      {isIncome ? "Progreso del objetivo" : "Consumo ejecutado"}
                    </span>

                    <strong>
                      {execution.percentage.toFixed(1)}%
                    </strong>
                  </div>

                  <div className={styles.remaining}>
                    <span className={styles.footerLabel}>
                      {isIncome
                        ? isGoalExceeded
                          ? "Sobre el objetivo"
                          : "Por alcanzar"
                        : isExceeded
                          ? "Exceso"
                          : "Disponible del presupuesto"}
                    </span>

                    <strong
                      className={isExceeded ? styles.negative : ""}
                    >
                      {formatCurrency(
                        Math.abs(execution.remainingMinor),
                        execution.currency
                      )}
                    </strong>
                  </div>
                </div>

                <div className={styles.cardActions}>
                  {isArchived ? (
                    <>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={isActionLoading}
                        onClick={() => handleDuplicate(execution)}
                        leftIcon={<Copy size={16} />}
                      >
                        Duplicar
                      </Button>

                      <Button
                        type="button"
                        variant="secondary"
                        disabled={isActionLoading}
                        onClick={() => handleRestore(execution)}
                        leftIcon={<RotateCcw size={16} />}
                      >
                        {isActionLoading ? "Procesando..." : "Reactivar"}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={isActionLoading}
                        onClick={() => openRecurringModal(execution)}
                        leftIcon={<CalendarDays size={16} />}
                      >
                        Repetir
                      </Button>

                      <Button
                        type="button"
                        variant="secondary"
                        disabled={isActionLoading}
                        onClick={() => handleDuplicate(execution)}
                        leftIcon={<Copy size={16} />}
                      >
                        Duplicar
                      </Button>

                      <Button
                        type="button"
                        variant="secondary"
                        disabled={isActionLoading}
                        onClick={() => setEditingBudget(execution)}
                        leftIcon={<Pencil size={16} />}
                      >
                        Editar
                      </Button>

                      <Button
                        type="button"
                        variant="secondary"
                        disabled={isActionLoading}
                        onClick={() => handleArchive(execution)}
                        leftIcon={<Archive size={16} />}
                      >
                        Archivar
                      </Button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {(createModalOpen || duplicatingBudget) && (
        <Modal
          isOpen={createModalOpen || Boolean(duplicatingBudget)}
          onClose={closeModal}
          title={duplicatingBudget ? "Duplicar presupuesto" : "Nuevo presupuesto"}
          size="md"
        >
          <BudgetForm
            categories={categories}
            period={period}
            defaultCurrency={activeWorkspace.defaultCurrency}
            initialValues={
              duplicatingBudget
                ? {
                    categoryType: duplicatingBudget.categoryType,
                    categoryId: duplicatingBudget.categoryId,
                    amountMinor: duplicatingBudget.amountMinor,
                    currency: duplicatingBudget.currency,
                  }
                : undefined
            }
            onClose={closeModal}
            onSuccess={handleSuccess}
          />
        </Modal>
      )}

      {recurringBudget && (
        <Modal
          isOpen={Boolean(recurringBudget)}
          onClose={closeModal}
          title="Generar presupuestos recurrentes"
          size="md"
        >
          <div className={styles.state}>
            <p>
              Se crearán copias de <strong>{formatCurrency(
                recurringBudget.amountMinor,
                recurringBudget.currency
              )}</strong> para los meses siguientes a{" "}
              <strong>{formatPeriod(recurringBudget.period)}</strong>.
            </p>

            <label>
              Cantidad de meses
              <input
                className={styles.periodInput}
                type="number"
                min={1}
                max={12}
                value={recurringMonths}
                disabled={recurringLoading}
                onChange={(event) =>
                  setRecurringMonths(
                    Math.min(12, Math.max(1, Number(event.target.value) || 1))
                  )
                }
              />
            </label>

            <div className={styles.cardActions}>
              <Button
                type="button"
                variant="primary"
                disabled={recurringLoading}
                onClick={handlePreviewRecurring}
              >
                {recurringLoading ? "Consultando..." : "Previsualizar periodos"}
              </Button>
            </div>

            {recurringError && (
              <p className={styles.error} role="alert">{recurringError}</p>
            )}

            {recurringPreview.length > 0 && (
              <>
                <h3>Vista previa</h3>
                <ul>
                  {recurringPreview.map((item) => (
                    <li key={item.period}>
                      {formatPeriod(item.period)} —{" "}
                      {item.exists ? "Ya existe; se omitirá" : "Se creará"}
                    </li>
                  ))}
                </ul>
                <p>
                  Se crearán {recurringPreview.filter((item) => !item.exists).length}{" "}
                  de {recurringPreview.length} presupuestos.
                </p>
                <div className={styles.cardActions}>
                  <Button
                    type="button"
                    variant="primary"
                    disabled={
                      recurringLoading ||
                      recurringPreview.every((item) => item.exists)
                    }
                    onClick={handleConfirmRecurring}
                  >
                    {recurringLoading ? "Generando..." : "Confirmar generación"}
                  </Button>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}

      {editingBudget && (
        <Modal
          isOpen={Boolean(editingBudget)}
          onClose={closeModal}
          title="Editar presupuesto"
          size="md"
        >
          <BudgetForm
            categories={categories}
            period={editingBudget.period}
            defaultCurrency={editingBudget.currency}
            budget={editingBudget}
            onClose={closeModal}
            onSuccess={handleSuccess}
          />
        </Modal>
      )}
    </section>
  );
}
