
"use client";

import { useEffect, useMemo, useState } from "react";

import { useWorkspace } from "@/contexts/WorkspaceProvider";
import { formatCurrency } from "@/lib/currency/currency";

import styles from "./TransactionList.module.scss";
import TransactionForm, { type EditableTransactionInput } from "./TransactionForm";
import Button from "@/components/ui/Button";

type TransactionType =
  | "income"
  | "expense"
  | "transfer"
  | "card_purchase"
  | "card_interest"
  | "card_refund"
  | "card_payment"
  | "loan_disbursement"
  | "loan_repayment"
  | "debt_payment"
  | "adjustment";

type TransactionStatus = "pending" | "confirmed" | "cancelled";

interface Account {
  id: string;
  name: string;
  type: string;
  currency: string;
}

interface Category {
  id: string;
  name: string;
  type: "income" | "expense";
  children: Category[];
}

interface CategoryOption {
  id: string;
  name: string;
  type: "income" | "expense";
  level: number;
}

interface PopulatedAccount {
  _id: string;
  name: string;
  type: string;
  currency: string;
}

interface PopulatedCategory {
  _id: string;
  name: string;
  icon?: string;
  color?: string;
}

interface Transaction {
  id: string;
  type: TransactionType;
  description: string;
  date: string;
  amountMinor: number;
  currency: string;
  status: TransactionStatus;
  reversed?: boolean;
  accountId: PopulatedAccount | null;
  destinationAccountId: PopulatedAccount | null;
  creditCardAccountId?: PopulatedAccount | null;
  originalTransactionId?: string | null;
  categoryId: PopulatedCategory | null;
  splits?: {
    amountMinor: number;
    categoryId: PopulatedCategory | null;
  }[];
  exchange?: {
    fromCurrency: string;
    toCurrency: string;
    rate: string;
    convertedAmountMinor: number;
  } | null;
  fee?: {
    amountMinor: number;
    currency: string;
    categoryId: PopulatedCategory | null;
  } | null;
  notes?: string | null;
}

interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface TransactionsResponse {
  success: boolean;
  message?: string;
  data: Transaction[];
  pagination: Pagination;
}

interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

const TYPE_LABELS: Record<TransactionType, string> = {
  income: "Ingreso",
  expense: "Gasto",
  transfer: "Transferencia",
  card_purchase: "Compra con tarjeta",
  card_interest: "Intereses de tarjeta",
  card_refund: "Reembolso de tarjeta",
  card_payment: "Pago de tarjeta",
  loan_disbursement: "Desembolso de préstamo",
  loan_repayment: "Abono a préstamo",
  debt_payment: "Pago de deuda",
  adjustment: "Ajuste",
};

const STATUS_LABELS: Record<TransactionStatus, string> = {
  pending: "Pendiente",
  confirmed: "Confirmado",
  cancelled: "Cancelado",
};

function flattenCategories(
  categories: Category[],
  level = 0
): CategoryOption[] {
  return categories.flatMap((category) => [
    {
      id: category.id,
      name: category.name,
      type: category.type,
      level,
    },
    ...flattenCategories(category.children ?? [], level + 1),
  ]);
}

function formatDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Fecha inválida";

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function getCategoryLabel(transaction: Transaction): string {
  if (transaction.categoryId?.name) {
    return transaction.categoryId.name;
  }

  const splitNames = transaction.splits
    ?.map((split) => split.categoryId?.name)
    .filter(Boolean);

  if (splitNames?.length) {
    return splitNames.join(", ");
  }

  return transaction.type === "transfer" ? "Sin categoría" : "Sin categoría";
}

function getTypeClass(type: TransactionType): string {
  if (type === "income") return styles.income;
  if (type === "expense") return styles.expense;
  if (type === "transfer") return styles.transfer;

  return styles.neutral;
}

export default function TransactionList() {
  const { activeWorkspace, isLoading: workspaceLoading } = useWorkspace();
  const workspaceId = activeWorkspace?.id;

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });

  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<EditableTransactionInput | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [processingTransactionId, setProcessingTransactionId] = useState<string | null>(null);


  const categoryOptions = useMemo(
    () => categories,
    [categories]
  );

  // Cargar cuentas y categorías al cambiar de workspace.
  useEffect(() => {
    if (workspaceLoading || !workspaceId) return;

    const controller = new AbortController();

    async function loadFilters() {
      try {
        const [accountsResponse, categoriesResponse] = await Promise.all([
          fetch("/api/v1/accounts", {
            credentials: "include",
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/api/v1/categories", {
            credentials: "include",
            cache: "no-store",
            signal: controller.signal,
          }),
        ]);

        const accountsResult: ApiResponse<Account[]> =
          await accountsResponse.json();

        const categoriesResult: ApiResponse<{
          income: Category[];
          expense: Category[];
          total: number;
        }> = await categoriesResponse.json();

        if (!accountsResponse.ok || !accountsResult.success) {
          throw new Error(
            accountsResult.message ?? "No fue posible cargar las cuentas."
          );
        }

        if (!categoriesResponse.ok || !categoriesResult.success) {
          throw new Error(
            categoriesResult.message ?? "No fue posible cargar las categorías."
          );
        }

        setAccounts(accountsResult.data);

        setCategories([
          ...flattenCategories(categoriesResult.data.income ?? []),
          ...flattenCategories(categoriesResult.data.expense ?? []),
        ]);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;

        setError(
          err instanceof Error
            ? err.message
            : "No fue posible cargar los filtros."
        );
      }
    }

    void loadFilters();

    return () => controller.abort();
  }, [workspaceId, workspaceLoading]);

  // Buscar movimientos. La búsqueda de texto tiene un pequeño debounce.
  useEffect(() => {
    if (workspaceLoading || !workspaceId) return;

    const controller = new AbortController();

    const timeout = window.setTimeout(async () => {
      try {
        setIsLoading(true);
        setError(null);

        const params = new URLSearchParams({
          page: String(pagination.page),
          limit: String(pagination.limit),
        });

        if (search.trim()) params.set("search", search.trim());
        if (type) params.set("type", type);
        if (status) params.set("status", status);
        if (accountId) params.set("accountId", accountId);
        if (categoryId) params.set("categoryId", categoryId);
        if (startDate) params.set("startDate", startDate);
        if (endDate) params.set("endDate", endDate);

        const response = await fetch(
          `/api/v1/transactions?${params.toString()}`,
          {
            credentials: "include",
            cache: "no-store",
            signal: controller.signal,
          }
        );

        const result: TransactionsResponse = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.message ?? "No fue posible cargar los movimientos."
          );
        }

        setTransactions(result.data);
        setPagination(result.pagination);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;

        setError(
          err instanceof Error
            ? err.message
            : "Error al consultar los movimientos."
        );

        setTransactions([]);
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }, 300);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [
    workspaceId,
    workspaceLoading,
    search,
    type,
    status,
    accountId,
    categoryId,
    startDate,
    endDate,
    pagination.page,
    pagination.limit,
    refreshKey,
  ]);

  async function handlePendingAction(
    transaction: Transaction,
    action: "confirm" | "cancel" | "delete"
  ) {
    const actionLabels = {
      confirm: "confirmar",
      cancel: "cancelar",
      delete: "eliminar",
    };

    if (
      action !== "confirm" &&
      !window.confirm(`¿Seguro que deseas ${actionLabels[action]} este movimiento?`)
    ) {
      return;
    }

    setProcessingTransactionId(transaction.id);
    setError(null);

    try {
      const response = await fetch(
        action === "delete"
          ? `/api/v1/transactions/${transaction.id}`
          : `/api/v1/transactions/${transaction.id}/${action}`,
        {
          method: action === "delete" ? "DELETE" : "POST",
          credentials: "include",
          cache: "no-store",
        }
      );

      const result: { success: boolean; message?: string } =
        await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message ?? `No fue posible ${actionLabels[action]} el movimiento.`);
      }

      setRefreshKey((current) => current + 1);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Error al ${actionLabels[action]} el movimiento.`
      );
    } finally {
      setProcessingTransactionId(null);
    }
  }

  function resetFilters() {
    setSearch("");
    setType("");
    setStatus("");
    setAccountId("");
    setCategoryId("");
    setStartDate("");
    setEndDate("");
    setPagination((current) => ({ ...current, page: 1 }));
  }

  function updateFilter<T>(
    setter: (value: T) => void,
    value: T
  ) {
    setter(value);
    setPagination((current) => ({ ...current, page: 1 }));
  }

  if (workspaceLoading) {
    return <div className={styles.state}>Cargando workspace...</div>;
  }

  if (!workspaceId) {
    return (
      <section className={styles.container}>
        <div className={styles.state}>No hay un workspace activo.</div>
      </section>
    );
  }

  return (
    <section className={styles.container}>
      <header className={styles.heading}>
        <div>
          <span className={styles.eyebrow}>REGISTRO FINANCIERO</span>
          <h1>Movimientos</h1>
          <p>Consulta tus ingresos, gastos y transferencias.</p>
        </div>

        <Button
          type="button"
          onClick={() => setShowForm(true)}
        >
          Nuevo movimiento
        </Button>
      </header>

      <section className={styles.filters}>
        <div className={styles.searchField}>
          <label htmlFor="transaction-search">Buscar</label>
          <input
            id="transaction-search"
            type="search"
            placeholder="Buscar por descripción..."
            value={search}
            onChange={(event) =>
              updateFilter(setSearch, event.target.value)
            }
          />
        </div>

        <div className={styles.filterField}>
          <label htmlFor="transaction-type">Tipo</label>
          <select
            id="transaction-type"
            value={type}
            onChange={(event) =>
              updateFilter(setType, event.target.value)
            }
          >
            <option value="">Todos los tipos</option>
            {Object.entries(TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.filterField}>
          <label htmlFor="transaction-status">Estado</label>
          <select
            id="transaction-status"
            value={status}
            onChange={(event) =>
              updateFilter(setStatus, event.target.value)
            }
          >
            <option value="">Todos los estados</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.filterField}>
          <label htmlFor="transaction-account">Cuenta</label>
          <select
            id="transaction-account"
            value={accountId}
            onChange={(event) =>
              updateFilter(setAccountId, event.target.value)
            }
          >
            <option value="">Todas las cuentas</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} · {account.currency}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.filterField}>
          <label htmlFor="transaction-category">Categoría</label>
          <select
            id="transaction-category"
            value={categoryId}
            onChange={(event) =>
              updateFilter(setCategoryId, event.target.value)
            }
          >
            <option value="">Todas las categorías</option>
            {categoryOptions.map((category) => (
              <option key={category.id} value={category.id}>
                {"— ".repeat(category.level)}
                {category.name}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.filterField}>
          <label htmlFor="transaction-start">Desde</label>
          <input
            id="transaction-start"
            type="date"
            value={startDate}
            max={endDate || undefined}
            onChange={(event) =>
              updateFilter(setStartDate, event.target.value)
            }
          />
        </div>

        <div className={styles.filterField}>
          <label htmlFor="transaction-end">Hasta</label>
          <input
            id="transaction-end"
            type="date"
            value={endDate}
            min={startDate || undefined}
            onChange={(event) =>
              updateFilter(setEndDate, event.target.value)
            }
          />
        </div>

        <Button
          type="button"
          className={styles.resetButton}
          onClick={resetFilters}
        >
          Limpiar filtros
        </Button>
      </section>

      <div className={styles.listHeading}>
        <h2>Historial</h2>
        <span>{pagination.total} movimientos</span>
      </div>

      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}

      {isLoading ? (
        <div className={styles.state}>Cargando movimientos...</div>
      ) : transactions.length === 0 ? (
        <div className={styles.empty}>
          <h3>No hay movimientos</h3>
          <p>
            No encontramos movimientos con los filtros seleccionados.
          </p>
        </div>
      ) : (
        <div className={styles.transactionList}>
          {transactions.map((transaction) => (
            <article className={styles.transaction} key={transaction.id}>
              <div
                className={`${styles.typeIcon} ${getTypeClass(transaction.type)}`}
                aria-hidden="true"
              >
                {transaction.type === "income"
                  ? "+"
                  : transaction.type === "expense"
                    ? "−"
                    : transaction.type === "transfer" || transaction.type === "card_payment"
                      ? "⇄"
                      : transaction.type === "card_purchase" || transaction.type === "card_interest"
                        ? "−"
                        : transaction.type === "card_refund"
                          ? "+"
                          : "•"}
              </div>

              <div className={styles.transactionInfo}>
                <strong>{transaction.description}</strong>

                <span>
                  {TYPE_LABELS[transaction.type]} ·{" "}
                  {formatDate(transaction.date)}
                </span>

                <span>
                  {transaction.type === "transfer" || transaction.type === "card_payment"
                    ? `${transaction.accountId?.name ?? "Cuenta no disponible"} → ${
                        (transaction.type === "card_payment"
                          ? transaction.creditCardAccountId?.name
                          : transaction.destinationAccountId?.name) ?? "Cuenta no disponible"
                      }`
                    : transaction.accountId?.name ?? "Cuenta no disponible"}
                </span>

                <span className={styles.category}>
                  {getCategoryLabel(transaction)}
                </span>

                {transaction.splits && transaction.splits.length > 0 && (
                  <span className={styles.detail}>
                    Movimiento dividido en {transaction.splits.length} categorías
                  </span>
                )}

                {transaction.fee && (
                  <span className={styles.detail}>
                    Comisión:{" "}
                    {formatCurrency(
                      transaction.fee.amountMinor,
                      transaction.fee.currency
                    )}
                  </span>
                )}

                {transaction.exchange && (
                  <span className={styles.detail}>
                    Recibido:{" "}
                    {formatCurrency(
                      transaction.exchange.convertedAmountMinor,
                      transaction.exchange.toCurrency
                    )}
                  </span>
                )}

                {transaction.notes && (
                  <span className={styles.notes}>{transaction.notes}</span>
                )}
              </div>

              <div className={styles.transactionFinancial}>
                <strong className={getTypeClass(transaction.type)}>
                  {transaction.type === "income" || transaction.type === "card_refund" ? "+" : ""}
                  {transaction.type === "expense" || transaction.type === "card_purchase" || transaction.type === "card_interest" ? "−" : ""}
                  {formatCurrency(
                    transaction.amountMinor,
                    transaction.currency
                  )}
                </strong>

                <span
                  className={`${styles.status} ${
                    transaction.reversed
                      ? styles.reversed
                      : styles[transaction.status]
                  }`}
                >
                  {transaction.reversed
                    ? "Revertido"
                    : STATUS_LABELS[transaction.status]}
                </span>

                {transaction.status === "pending" && (
                  <div className={styles.transactionActions}>
                    {(
                      transaction.type === "income" ||
                      transaction.type === "expense" ||
                      transaction.type === "transfer" ||
                      transaction.type === "card_purchase"
                    ) && (
                      <Button
                        type="button"
                        className={styles.secondaryActionButton}
                        disabled={processingTransactionId === transaction.id}
                        onClick={() => setEditingTransaction(transaction as EditableTransactionInput)}
                      >
                        Editar
                      </Button>
                    )}
                    <Button
                      type="button"
                      className={styles.confirmButton}
                      disabled={processingTransactionId === transaction.id}
                      onClick={() => void handlePendingAction(transaction, "confirm")}
                    >
                      {processingTransactionId === transaction.id ? "Procesando..." : "Confirmar"}
                    </Button>
                    <Button
                      type="button"
                      className={styles.secondaryActionButton}
                      disabled={processingTransactionId === transaction.id}
                      onClick={() => void handlePendingAction(transaction, "cancel")}
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="button"
                      className={styles.deleteButton}
                      disabled={processingTransactionId === transaction.id}
                      onClick={() => void handlePendingAction(transaction, "delete")}
                    >
                      Eliminar
                    </Button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {pagination.totalPages > 1 && (
        <nav className={styles.pagination} aria-label="Paginación">
          <Button
            type="button"
            disabled={pagination.page <= 1 || isLoading}
            onClick={() =>
              setPagination((current) => ({
                ...current,
                page: current.page - 1,
              }))
            }
          >
            Anterior
          </Button>

          <span>
            Página {pagination.page} de {pagination.totalPages}
          </span>

          <Button
            type="button"
            disabled={
              pagination.page >= pagination.totalPages || isLoading
            }
            onClick={() =>
              setPagination((current) => ({
                ...current,
                page: current.page + 1,
              }))
            }
          >
            Siguiente
          </Button>
        </nav>
      )}

      {(showForm || editingTransaction) && (
        <div className={styles.modalOverlay} role="presentation">
          <div
            className={styles.modalContent}
            role="dialog"
            aria-modal="true"
            aria-label={editingTransaction ? "Editar movimiento" : "Nuevo movimiento"}
          >
            <TransactionForm
              initialTransaction={editingTransaction ?? undefined}
              onClose={() => {
                setShowForm(false);
                setEditingTransaction(null);
              }}
              onSuccess={() => {
                setShowForm(false);
                setEditingTransaction(null);
                setPagination((current) => ({
                  ...current,
                  page: 1,
                }));
                setRefreshKey((current) => current + 1);
              }}
            />
          </div>
        </div>
      )}
    </section>
  );
}
