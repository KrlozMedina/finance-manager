"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";

import { formatCurrency } from "@/lib/currency/currency";
import type { AccountCardData } from "@/components/accounts/AccountCard";

import styles from "./AccountDetails.module.scss";
import TransactionForm, { type EditableTransactionInput } from "@/components/transactions/TransactionForm";
import CardRefundForm, { type RefundablePurchase } from "@/components/transactions/CardRefundForm";
import { useWorkspace } from "@/contexts/WorkspaceProvider";
import Button from "@/components/ui/Button";

interface AccountWithBalance extends AccountCardData {
  balanceMinor: number;
}

interface AccountResponse {
  success: boolean;
  message?: string;
  data?: AccountWithBalance[];
}

interface PopulatedAccount {
  _id?: string;
  id?: string;
  name?: string;
  currency?: string;
}

interface PopulatedCategory {
  id?: string;
  _id?: string;
  name?: string;
  icon?: string;
}

interface TransactionSplit {
  categoryId: string | PopulatedCategory;
  amountMinor: number;
}

interface Transaction {
  id: string;
  type: string;
  description: string;
  amountMinor: number;
  currency: string;
  date: string;
  status: string;
  accountId: string | PopulatedAccount;
  destinationAccountId?: string | PopulatedAccount | null;
  creditCardAccountId?: string | PopulatedAccount | null;
  exchange?: {
    fromCurrency: string;
    toCurrency: string;
    rate: string;
    convertedAmountMinor: number;
  } | null;
  categoryId?: string | PopulatedCategory | null;
  fee?: {
    amountMinor: number;
    currency: string;
    categoryId: string | PopulatedCategory;
  } | null;
  splits?: TransactionSplit[];
  originalTransactionId?: string | null;
}

interface TransactionsResponse {
  success: boolean;
  message?: string;
  data?: Transaction[];
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

type TransactionType =
  | "income"
  | "expense"
  | "transfer"
  | "card_purchase"
  | "card_interest"
  | "card_refund"
  | "card_payment"
  | "";

const PAGE_SIZE = 20;

const ACCOUNT_TYPE_LABELS: Record<AccountCardData["type"], string> = {
  bank: "Cuenta bancaria",
  savings: "Cuenta de ahorros",
  cash: "Efectivo",
  digital_wallet: "Billetera digital",
  credit_card: "Tarjeta de crédito",
  loan_liability: "Préstamo por pagar",
  loan_receivable: "Préstamo por cobrar",
};

const TYPE_LABELS: Record<string, string> = {
  income: "Ingreso",
  expense: "Gasto",
  transfer: "Transferencia",
  loan_disbursement: "Desembolso de préstamo",
  loan_repayment: "Abono a préstamo",
  debt_payment: "Pago de deuda",
  adjustment: "Ajuste",
  card_purchase: "Compra con tarjeta",
  card_interest: "Intereses de tarjeta",
  card_refund: "Reembolso de tarjeta",
  card_payment: "Pago de tarjeta",
};

function getId(value: string | PopulatedAccount | null | undefined): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value.id ?? value._id ?? "";
}

function getAccountName(
  value: string | PopulatedAccount | null | undefined
): string {
  if (!value) return "Cuenta no disponible";
  if (typeof value === "string") return "Cuenta relacionada";
  return value.name ?? "Cuenta no disponible";
}

function formatAmount(amount: number, currency: string): string {
  try {
    return formatCurrency(amount, currency);
  } catch {
    return `${amount} ${currency}`;
  }
}

function formatDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Fecha no disponible";

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export default function AccountDetails() {
  const params = useParams<{ accountId: string }>();
  const router = useRouter();
  const accountId = params.accountId;
  const { activeWorkspace, isLoading: isWorkspaceLoading } = useWorkspace();
  const workspaceId = activeWorkspace?.id;

  const [account, setAccount] = useState<AccountWithBalance | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    total: 0,
    totalPages: 0,
  });

  const [type, setType] = useState<TransactionType>("");
  const [status, setStatus] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const [loadingAccount, setLoadingAccount] = useState(true);
  const [loadingTransactions, setLoadingTransactions] = useState(true);
  const [error, setError] = useState("");
  const [showPurchaseForm, setShowPurchaseForm] = useState(false);
  const [showCardPaymentForm, setShowCardPaymentForm] = useState(false);
  const [showMovementForm, setShowMovementForm] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<EditableTransactionInput | null>(null);
  const [movementType, setMovementType] = useState<"income" | "expense" | "transfer">("expense");
  const [selectedPurchaseForRefund, setSelectedPurchaseForRefund] = useState<Transaction | null>(null);
  const [confirmingRefundId, setConfirmingRefundId] = useState<string | null>(null);

  useEffect(() => {
    if (isWorkspaceLoading || !workspaceId) return;
    const controller = new AbortController();

    async function loadAccount() {
      try {
        setLoadingAccount(true);
        setError("");

        const response = await fetch("/api/v1/accounts/summary", {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });

        const result: AccountResponse = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(result.message || "No fue posible consultar la cuenta.");
        }

        const selected = result.data?.find(
          (item) => item.id === accountId
        );

        if (!selected) {
          throw new Error("La cuenta no existe o no está disponible.");
        }

        setAccount(selected);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;

        setError(
          err instanceof Error ? err.message : "Error al consultar la cuenta."
        );
      } finally {
        if (!controller.signal.aborted) setLoadingAccount(false);
      }
    }

    void loadAccount();

    return () => controller.abort();
  }, [accountId, workspaceId, isWorkspaceLoading]);

  const loadTransactions = useCallback(async (signal?: AbortSignal) => {
    try {
      const query = new URLSearchParams({
        accountId,
        page: String(pagination.page),
        limit: String(PAGE_SIZE),
      });

      if (type) query.set("type", type);
      if (status) query.set("status", status);
      if (startDate) query.set("startDate", startDate);
      if (endDate) query.set("endDate", endDate);

      const response = await fetch(
        `/api/v1/transactions?${query.toString()}`,
        {
          credentials: "include",
          cache: "no-store",
          signal,
        }
      );

      const result: TransactionsResponse = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || "No fue posible consultar los movimientos.");
      }

      setTransactions(result.data ?? []);
      setPagination((current) => ({
        ...current,
        total: result.pagination?.total ?? 0,
        totalPages: result.pagination?.totalPages ?? 0,
      }));
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;

      setError(
        err instanceof Error ? err.message : "Error al consultar los movimientos."
      );
    } finally {
      if (!signal?.aborted) setLoadingTransactions(false);
    }
  }, [
    accountId,
    pagination.page,
    type,
    status,
    startDate,
    endDate,
  ]);

  useEffect(() => {
    if (isWorkspaceLoading || !workspaceId) return;

    const controller = new AbortController();
    const query = new URLSearchParams({
      accountId,
      page: String(pagination.page),
      limit: String(PAGE_SIZE),
    });

    if (type) query.set("type", type);
    if (status) query.set("status", status);
    if (startDate) query.set("startDate", startDate);
    if (endDate) query.set("endDate", endDate);

    void fetch(`/api/v1/transactions?${query.toString()}`, {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const result: TransactionsResponse = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.message || "No fue posible consultar los movimientos."
          );
        }

        setTransactions(result.data ?? []);
        setPagination((current) => ({
          ...current,
          total: result.pagination?.total ?? 0,
          totalPages: result.pagination?.totalPages ?? 0,
        }));
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") return;

        setError(
          err instanceof Error
            ? err.message
            : "Error al consultar los movimientos."
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingTransactions(false);
      });

    return () => controller.abort();
  }, [
    accountId,
    pagination.page,
    type,
    status,
    startDate,
    endDate,
    workspaceId,
    isWorkspaceLoading,
  ]);

  async function handlePendingAction(
    transactionId: string,
    action: "confirm" | "cancel" | "delete"
  ) {
    const actionLabels = {
      confirm: "confirmar",
      cancel: "cancelar",
      delete: "eliminar",
    };

    if (
      action !== "confirm" &&
      !window.confirm(
        action === "delete"
          ? "¿Deseas eliminar este movimiento pendiente? Se ocultará del historial y no modificará los saldos."
          : "¿Deseas cancelar este movimiento pendiente? Esta acción no modificará los saldos."
      )
    ) {
      return;
    }

    try {
      setConfirmingRefundId(transactionId);
      setError("");

      const response = await fetch(
        action === "delete"
          ? `/api/v1/transactions/${transactionId}`
          : `/api/v1/transactions/${transactionId}/${action}`,
        {
          method: action === "delete" ? "DELETE" : "POST",
          credentials: "include",
          cache: "no-store",
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || `No fue posible ${actionLabels[action]} el movimiento.`
        );
      }

      await loadTransactions();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Error al ${actionLabels[action]} el movimiento.`
      );
    } finally {
      setConfirmingRefundId(null);
    }
  }

  function resetFilters() {
    setType("");
    setStatus("");
    setStartDate("");
    setEndDate("");
    setPagination((current) => ({ ...current, page: 1 }));
  }

  if (isWorkspaceLoading) {
    return <div className={styles.state}>Cargando workspace...</div>;
  }

  if (!workspaceId) {
    return (
      <section className={styles.container}>
        <p className={styles.error}>No hay un workspace activo.</p>
      </section>
    );
  }

  if (loadingAccount) {
    return <div className={styles.state}>Cargando cuenta...</div>;
  }

  if (!account) {
    return (
      <section className={styles.container}>
        <p className={styles.error}>{error || "No se encontró la cuenta."}</p>
        <Button type="button" onClick={() => router.push("/accounts")}>
          Volver a mis cuentas
        </Button>
      </section>
    );
  }

  const isLiability =
    account.type === "credit_card" || account.type === "loan_liability";

  const creditLimitMinor = account.details?.creditLimitMinor;
  const availableCreditMinor =
    account.type === "credit_card" && typeof creditLimitMinor === "number"
      ? Math.max(0, creditLimitMinor + account.balanceMinor)
      : null;

  const isCreditCard = account.type === "credit_card";

  const balanceLabel = isCreditCard
    ? account.balanceMinor > 0
      ? "Saldo a favor"
      : "Deuda actual"
    : account.type === "loan_liability"
      ? "Deuda pendiente"
      : account.type === "loan_receivable"
        ? "Por cobrar"
        : "Saldo actual";

  const displayedBalance = isCreditCard
    ? Math.abs(account.balanceMinor)
    : isLiability
      ? Math.abs(account.balanceMinor)
      : account.balanceMinor;

  return (
    <section className={styles.container}>
      {showPurchaseForm && account.type === "credit_card" && (
        <div className={styles.modalOverlay} role="presentation">
          <div className={styles.modalContent} role="dialog" aria-modal="true" aria-label="Registrar compra con tarjeta">
            <TransactionForm
              initialAccountId={account.id}
              initialType="card_purchase"
              onClose={() => setShowPurchaseForm(false)}
              onSuccess={() => window.location.reload()}
            />
          </div>
        </div>
      )}
      {showCardPaymentForm && account.type === "credit_card" && (
        <div className={styles.modalOverlay} role="presentation">
          <div className={styles.modalContent} role="dialog" aria-modal="true" aria-label="Registrar pago de tarjeta">
            <TransactionForm
              initialType="card_payment"
              initialCreditCardAccountId={account.id}
              onClose={() => setShowCardPaymentForm(false)}
              onSuccess={() => window.location.reload()}
            />
          </div>
        </div>
      )}
      {showMovementForm && account.type !== "credit_card" && (
        <div className={styles.modalOverlay} role="presentation">
          <div className={styles.modalContent} role="dialog" aria-modal="true" aria-label={movementType === "income" ? "Registrar ingreso" : movementType === "transfer" ? "Registrar transferencia" : "Registrar gasto"}>
            <TransactionForm
              initialAccountId={account.id}
              initialType={movementType}
              onClose={() => setShowMovementForm(false)}
              onSuccess={() => window.location.reload()}
            />
          </div>
        </div>
      )}
      {editingTransaction && (
        <div className={styles.modalOverlay} role="presentation">
          <div className={styles.modalContent} role="dialog" aria-modal="true" aria-label="Editar movimiento pendiente">
            <TransactionForm
              initialTransaction={editingTransaction}
              onClose={() => setEditingTransaction(null)}
              onSuccess={() => {
                setEditingTransaction(null);
                void loadTransactions();
              }}
            />
          </div>
        </div>
      )}
      {selectedPurchaseForRefund && (
        <div className={styles.modalOverlay} role="presentation">
          <div className={styles.modalContent} role="dialog" aria-modal="true" aria-label="Solicitar reembolso">
            <CardRefundForm
              transaction={selectedPurchaseForRefund as RefundablePurchase}
              onClose={() => setSelectedPurchaseForRefund(null)}
              onSuccess={() => window.location.reload()}
            />
          </div>
        </div>
      )}
      <Button
        type="button"
        className={styles.backButton}
        onClick={() => router.push("/accounts")}
      >
        ← Volver a mis cuentas
      </Button>

      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Finanzas / Cuentas</p>
          <h1>{account.name}</h1>
          <p className={styles.subtitle}>
            {account.institution || "Cuenta financiera"} · {account.currency}
          </p>
        </div>

        <div className={styles.headerActions}>
          {account.status === "active" && account.type === "credit_card" && (
            <>
              <Button type="button" className={styles.purchaseButton} onClick={() => setShowPurchaseForm(true)}>
                Registrar compra
              </Button>
              <Button type="button" className={styles.purchaseButton} onClick={() => setShowCardPaymentForm(true)}>
                Registrar pago
              </Button>
            </>
          )}
          {account.status === "active" &&
            (account.type === "loan_liability" ||
              account.type === "loan_receivable") && (
              <Button
                type="button"
                className={styles.purchaseButton}
                onClick={() => {
                  setMovementType("transfer");
                  setShowMovementForm(true);
                }}
              >
                Registrar transferencia
              </Button>
            )}

          {account.status === "active" &&
            account.type !== "credit_card" &&
            account.type !== "loan_liability" &&
            account.type !== "loan_receivable" && (
              <>
                <Button
                  type="button"
                  className={styles.purchaseButton}
                  onClick={() => {
                    setMovementType("expense");
                    setShowMovementForm(true);
                  }}
                >
                  Registrar gasto
                </Button>
                <Button
                  type="button"
                  className={styles.purchaseButton}
                  onClick={() => {
                    setMovementType("income");
                    setShowMovementForm(true);
                  }}
                >
                  Registrar ingreso
                </Button>
              </>
            )}
          <span className={styles.status}>
            {account.status === "active" ? "Activa" : "Archivada"}
          </span>
        </div>
      </header>

      <section className={styles.balanceCard}>
        <span>{balanceLabel}</span>
        <strong>
          {formatAmount(displayedBalance, account.currency)}
        </strong>
        <small>
          {account.visibility === "shared" ? "Cuenta compartida" : "Cuenta privada"}
        </small>
      </section>

      <section className={styles.information}>
        <h2>Información de la cuenta</h2>

        <dl>
          <div>
            <dt>Tipo</dt>
            <dd>{ACCOUNT_TYPE_LABELS[account.type]}</dd>
          </div>
          <div>
            <dt>Institución</dt>
            <dd>{account.institution || "No especificada"}</dd>
          </div>
          <div>
            <dt>Moneda</dt>
            <dd>{account.currency}</dd>
          </div>
          <div>
            <dt>Fecha de apertura</dt>
            <dd>{formatDate(account.openingDate)}</dd>
          </div>

          {account.details?.last4 && (
            <div>
              <dt>Últimos cuatro dígitos</dt>
              <dd>•••• {account.details.last4}</dd>
            </div>
          )}

          {typeof creditLimitMinor === "number" && (
            <>
              <div>
                <dt>Cupo total</dt>
                <dd>{formatAmount(creditLimitMinor, account.currency)}</dd>
              </div>
              {availableCreditMinor !== null && (
                <div>
                  <dt>Cupo disponible</dt>
                  <dd>{formatAmount(availableCreditMinor, account.currency)}</dd>
                </div>
              )}
            </>
          )}

          {account.details?.cutoffDay && (
            <div>
              <dt>Día de corte</dt>
              <dd>{account.details.cutoffDay}</dd>
            </div>
          )}

          {account.details?.paymentDay && (
            <div>
              <dt>Día de pago</dt>
              <dd>{account.details.paymentDay}</dd>
            </div>
          )}
        </dl>
      </section>

      <section className={styles.history}>
        <div className={styles.historyHeader}>
          <div>
            <h2>Historial de movimientos</h2>
            <p>{pagination.total} movimientos encontrados</p>
          </div>
        </div>

        <div className={styles.filters}>
          <label>
            Tipo
            <select
              value={type}
              onChange={(event) => {
                setType(event.target.value as TransactionType);
                setPagination((current) => ({ ...current, page: 1 }));
              }}
            >
              <option value="">Todos</option>
              <option value="income">Ingresos</option>
              <option value="expense">Gastos</option>
              <option value="transfer">Transferencias</option>
              {account.type === "credit_card" && (
                <>
                  <option value="card_purchase">Compras con tarjeta</option>
                  <option value="card_interest">Intereses</option>
                  <option value="card_refund">Reembolsos</option>
                  <option value="card_payment">Pagos de tarjeta</option>
                </>
              )}
            </select>
          </label>

          <label>
            Estado
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPagination((current) => ({ ...current, page: 1 }));
              }}
            >
              <option value="">Todos</option>
              <option value="confirmed">Confirmados</option>
              <option value="pending">Pendientes</option>
              <option value="cancelled">Cancelados</option>
            </select>
          </label>

          <label>
            Desde
            <input
              type="date"
              value={startDate}
              max={endDate || undefined}
              onChange={(event) => {
                setStartDate(event.target.value);
                setPagination((current) => ({ ...current, page: 1 }));
              }}
            />
          </label>

          <label>
            Hasta
            <input
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(event) => {
                setEndDate(event.target.value);
                setPagination((current) => ({ ...current, page: 1 }));
              }}
            />
          </label>

          <Button type="button" onClick={resetFilters}>
            Limpiar filtros
          </Button>
        </div>

        {error && <p className={styles.error}>{error}</p>}

        {loadingTransactions ? (
          <div className={styles.state}>Cargando movimientos...</div>
        ) : transactions.length === 0 ? (
          <div className={styles.empty}>
            No hay movimientos para los filtros seleccionados.
          </div>
        ) : (
          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Movimiento</th>
                  <th>Fecha</th>
                  <th>Cuenta / categoría</th>
                  <th>Estado</th>
                  <th>Importe</th>
                </tr>
              </thead>

              <tbody>
                {transactions.map((transaction) => {
                  const isTransfer = transaction.type === "transfer";
                  const isCardPayment = transaction.type === "card_payment";
                  const isOutgoing = getId(transaction.accountId) === accountId;
                  const isCardPaymentToThisCard =
                    isCardPayment && getId(transaction.creditCardAccountId) === accountId;

                  const amount = isTransfer && !isOutgoing
                    ? transaction.exchange?.convertedAmountMinor ?? transaction.amountMinor
                    : transaction.amountMinor;

                  const currency = isTransfer && !isOutgoing
                    ? transaction.exchange?.toCurrency ?? transaction.currency
                    : transaction.currency;

                  const isNegative =
                    transaction.type === "expense" ||
                    transaction.type === "card_purchase" ||
                    transaction.type === "card_interest" ||
                    (isTransfer && isOutgoing) ||
                    (isCardPayment && !isCardPaymentToThisCard);

                  const relatedAccount = isTransfer
                    ? isOutgoing
                      ? transaction.destinationAccountId
                      : transaction.accountId
                    : isCardPayment
                      ? isCardPaymentToThisCard
                        ? transaction.accountId
                        : transaction.creditCardAccountId
                      : null;

                  const category =
                    transaction.categoryId &&
                    typeof transaction.categoryId !== "string"
                      ? transaction.categoryId.name
                      : null;

                  const splitCategories = (transaction.splits ?? [])
                    .map((split) => {
                      const splitCategory =
                        typeof split.categoryId === "string"
                          ? null
                          : split.categoryId;

                      return splitCategory
                        ? {
                            name: splitCategory.name ?? "Categoría",
                            amountMinor: split.amountMinor,
                          }
                        : null;
                    })
                    .filter(
                      (item): item is { name: string; amountMinor: number } =>
                        item !== null
                    );

                  return (
                    <tr key={transaction.id}>
                      <td>
                        <strong>{transaction.description}</strong>
                        {isTransfer && transaction.exchange && (
                          <small>
                            Tasa: 1 {transaction.exchange.fromCurrency} ={" "}
                            {transaction.exchange.rate} {transaction.exchange.toCurrency}
                          </small>
                        )}
                        {isTransfer && transaction.fee && (
                          <small>
                            Comisión:{" "}
                            {formatAmount(
                              transaction.fee.amountMinor,
                              transaction.fee.currency
                            )}
                          </small>
                        )}
                        <small>
                          {TYPE_LABELS[transaction.type] || transaction.type}
                          {category ? ` · ${category}` : ""}
                          {isTransfer
                            ? isOutgoing
                              ? " · Enviada"
                              : " · Recibida"
                            : ""}
                        </small>
                        {splitCategories.map((split, index) => (
                          <small key={`${split.name}-${index}`}>
                            {split.name}: {formatAmount(split.amountMinor, transaction.currency)}
                          </small>
                        ))}
                        {account.type === "credit_card" &&
                          transaction.type === "card_purchase" &&
                          transaction.status === "confirmed" && (
                            <Button
                              type="button"
                              className={styles.purchaseButton}
                              onClick={() => setSelectedPurchaseForRefund(transaction)}
                            >
                              Solicitar reembolso
                            </Button>
                          )}
                        {transaction.status === "pending" && (
                          <div>
                            {(
                              transaction.type === "income" ||
                              transaction.type === "expense" ||
                              transaction.type === "transfer" ||
                              transaction.type === "card_purchase"
                            ) && (
                              <Button
                                type="button"
                                className={styles.purchaseButton}
                                disabled={confirmingRefundId === transaction.id}
                                onClick={() => setEditingTransaction(transaction as EditableTransactionInput)}
                              >
                                Editar
                              </Button>
                            )}
                            <Button
                              type="button"
                              className={styles.purchaseButton}
                              disabled={confirmingRefundId === transaction.id}
                              onClick={() =>
                                void handlePendingAction(transaction.id, "confirm")
                              }
                            >
                              {confirmingRefundId === transaction.id
                                ? "Procesando..."
                                : "Confirmar"}
                            </Button>
                            <Button
                              type="button"
                              className={styles.purchaseButton}
                              disabled={confirmingRefundId === transaction.id}
                              onClick={() =>
                                void handlePendingAction(transaction.id, "cancel")
                              }
                            >
                              Cancelar
                            </Button>
                            <Button
                              type="button"
                              className={styles.purchaseButton}
                              disabled={confirmingRefundId === transaction.id}
                              onClick={() =>
                                void handlePendingAction(transaction.id, "delete")
                              }
                            >
                              Eliminar
                            </Button>
                          </div>
                        )}
                      </td>

                      <td>{formatDate(transaction.date)}</td>

                      <td>
                        {isTransfer || isCardPayment
                          ? getAccountName(relatedAccount)
                          : category || "—"}
                      </td>

                      <td>
                        <span className={styles.transactionStatus}>
                          {transaction.status === "confirmed"
                            ? "Confirmado"
                            : transaction.status === "pending"
                              ? "Pendiente"
                              : "Cancelado"}
                        </span>
                      </td>

                      <td className={isNegative ? styles.negative : styles.positive}>
                        {isNegative ? "−" : "+"}
                        {formatAmount(amount, currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {pagination.totalPages > 1 && (
          <div className={styles.pagination}>
            <Button
              type="button"
              disabled={pagination.page <= 1 || loadingTransactions}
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
                pagination.page >= pagination.totalPages ||
                loadingTransactions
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
          </div>
        )}
      </section>
    </section>
  );
}