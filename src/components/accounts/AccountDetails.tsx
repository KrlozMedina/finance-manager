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
import LoanForm from "@/components/loans/LoanForm";
import LoanPaymentForm from "@/components/loans/LoanPaymentForm";

interface AccountWithBalance extends AccountCardData {
  balanceMinor: number;
}

interface AccountResponse {
  success: boolean;
  message?: string;
  data?: AccountWithBalance[];
}

interface Loan {
  id: string;
  name: string;
  type: "payable" | "receivable";
  counterparty: string;
  origin: "new_disbursement" | "existing_balance";
  principalMinor: number;
  outstandingPrincipalMinor: number;
  currency: string;
  interestRate: string;
  amortizationMethod: "french" | "variable_principal";
  paymentFrequency: "weekly" | "biweekly" | "monthly" | "quarterly";
  installmentCount: number | null;
  startDate: string;
  firstPaymentDate?: string | null;
  dueDate?: string | null;
  status: "active" | "paid" | "cancelled";
  notes?: string | null;
}

interface LoanSchedule {
  id: string;
  installmentNumber: number;
  dueDate: string;
  principalMinor: number;
  interestMinor: number;
  otherChargesMinor: number;
  principalPaidMinor: number;
  interestPaidMinor: number;
  otherChargesPaidMinor: number;
  balanceAfterMinor: number;
  status: "pending" | "partial" | "paid" | "cancelled";
}

interface LoansResponse {
  success: boolean;
  message?: string;
  data?: Loan[];
}

interface LoanSchedulesResponse {
  success: boolean;
  message?: string;
  data?: {
    loanId: string;
    currentScheduleVersion: number;
    totalInstallments: number;
    schedules: LoanSchedule[];
  };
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
  reversed?: boolean;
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

const PAYMENT_FREQUENCY_LABELS: Record<Loan["paymentFrequency"], string> = {
  weekly: "Semanal",
  biweekly: "Quincenal",
  monthly: "Mensual",
  quarterly: "Trimestral",
};

const LOAN_STATUS_LABELS: Record<Loan["status"], string> = {
  active: "Activo",
  paid: "Pagado",
  cancelled: "Cancelado",
};

const SCHEDULE_STATUS_LABELS: Record<LoanSchedule["status"], string> = {
  pending: "Pendiente",
  partial: "Parcial",
  paid: "Pagada",
  cancelled: "Cancelada",
};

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
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loadingLoans, setLoadingLoans] = useState(false);
  const [loansError, setLoansError] = useState("");
  const [cancellingLoanId, setCancellingLoanId] = useState<string | null>(null);
  const [loanCancellationError, setLoanCancellationError] = useState("");
  const [expandedLoanId, setExpandedLoanId] = useState<string | null>(null);
  const [loanSchedules, setLoanSchedules] = useState<Record<string, LoanSchedule[]>>({});
  const [loadingSchedules, setLoadingSchedules] = useState<Record<string, boolean>>({});
  const [scheduleErrors, setScheduleErrors] = useState<Record<string, string>>({});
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
  const [selectedLoanPayment, setSelectedLoanPayment] = useState<{
    loan: Loan;
    schedule: LoanSchedule;
  } | null>(null);
  const [showLoanPaymentSelector, setShowLoanPaymentSelector] = useState(false);
  const [paymentSelectorLoanId, setPaymentSelectorLoanId] = useState("");
  const [paymentSelectorScheduleId, setPaymentSelectorScheduleId] = useState("");
  const [loadingPaymentSchedules, setLoadingPaymentSchedules] = useState(false);
  const [paymentSelectorError, setPaymentSelectorError] = useState("");

  const [loadingAccount, setLoadingAccount] = useState(true);
  const [loadingTransactions, setLoadingTransactions] = useState(true);
  const [error, setError] = useState("");
  const [showPurchaseForm, setShowPurchaseForm] = useState(false);
  const [showCardPaymentForm, setShowCardPaymentForm] = useState(false);
  const [showMovementForm, setShowMovementForm] = useState(false);
  const [showLoanForm, setShowLoanForm] = useState(false);
  const [editingLoan, setEditingLoan] = useState<Loan | null>(null);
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
      setLoadingTransactions(true);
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
    void loadTransactions(controller.signal);

    return () => controller.abort();
  }, [loadTransactions, workspaceId, isWorkspaceLoading]);

  useEffect(() => {
    if (!account || (account.type !== "loan_liability" && account.type !== "loan_receivable")) {
      setLoans([]);
      setExpandedLoanId(null);
      setLoanSchedules({});
      return;
    }

    const controller = new AbortController();
    // Capturar el ID antes de entrar en la función async para conservar
    // el estrechamiento de tipo de `account`.
    const selectedAccountId = account.id;

    async function loadLoans() {
      try {
        setLoadingLoans(true);
        setLoansError("");

        const response = await fetch(`/api/v1/accounts/${selectedAccountId}/loans`, {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });
        const result: LoansResponse = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(result.message || "No fue posible consultar los préstamos.");
        }

        setLoans(result.data ?? []);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        setLoansError(err instanceof Error ? err.message : "Error al consultar los préstamos.");
      } finally {
        if (!controller.signal.aborted) setLoadingLoans(false);
      }
    }

    void loadLoans();
    return () => controller.abort();
  }, [account]);

  async function handleCancelLoan(loan: Loan) {
    const confirmed = window.confirm(
      `¿Deseas cancelar el préstamo "${loan.name}"? Se revertirá el desembolso original y se cancelarán las cuotas pendientes. Esta acción no se puede deshacer.`
    );

    if (!confirmed) return;

    try {
      setCancellingLoanId(loan.id);
      setLoanCancellationError("");

      const response = await fetch(`/api/v1/loans/${loan.id}/cancel`, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
      });
      const result: { success: boolean; message?: string } = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || "No fue posible cancelar el préstamo.");
      }

      setLoans((current) =>
        current.map((item) =>
          item.id === loan.id
            ? { ...item, status: "cancelled" as const, outstandingPrincipalMinor: 0 }
            : item
        )
      );

      setLoanSchedules((current) => ({
        ...current,
        [loan.id]: (current[loan.id] ?? []).map((schedule) => ({
          ...schedule,
          status: schedule.status === "pending" ? "cancelled" : schedule.status,
        })),
      }));

      // Actualizar el saldo de la cuenta después de revertir el desembolso.
      try {
        const accountResponse = await fetch("/api/v1/accounts/summary", {
          credentials: "include",
          cache: "no-store",
        });
        const accountResult: AccountResponse = await accountResponse.json();

        if (accountResponse.ok && accountResult.success) {
          const refreshedAccount = accountResult.data?.find((item) => item.id === accountId);
          if (refreshedAccount) setAccount(refreshedAccount);
        } else {
          setLoanCancellationError(
            "El préstamo se canceló, pero no fue posible actualizar el saldo. Recarga la página."
          );
        }
      } catch {
        setLoanCancellationError(
          "El préstamo se canceló, pero no fue posible actualizar el saldo. Recarga la página."
        );
      }

      await loadTransactions();
    } catch (err) {
      setLoanCancellationError(
        err instanceof Error ? err.message : "Ocurrió un error al cancelar el préstamo."
      );
    } finally {
      setCancellingLoanId(null);
    }
  }

  async function toggleLoanSchedule(loanId: string) {
    if (expandedLoanId === loanId) {
      setExpandedLoanId(null);
      return;
    }

    setExpandedLoanId(loanId);
    if (loanSchedules[loanId]) return;

    try {
      setLoadingSchedules((current) => ({ ...current, [loanId]: true }));
      setScheduleErrors((current) => ({ ...current, [loanId]: "" }));

      const response = await fetch(`/api/v1/loans/${loanId}/schedules`, {
        credentials: "include",
        cache: "no-store",
      });
      const result: LoanSchedulesResponse = await response.json();

      if (!response.ok || !result.success || !result.data) {
        throw new Error(result.message || "No fue posible consultar el cronograma.");
      }

      setLoanSchedules((current) => ({
        ...current,
        [loanId]: result.data!.schedules,
      }));
    } catch (err) {
      setScheduleErrors((current) => ({
        ...current,
        [loanId]: err instanceof Error ? err.message : "Error al consultar el cronograma.",
      }));
    } finally {
      setLoadingSchedules((current) => ({ ...current, [loanId]: false }));
    }
  }

  async function handlePaymentLoanChange(loanId: string) {
    setPaymentSelectorLoanId(loanId);
    setPaymentSelectorScheduleId("");
    setPaymentSelectorError("");

    if (!loanId) return;

    const cachedSchedules = loanSchedules[loanId];
    if (cachedSchedules) {
      if (!cachedSchedules.some((schedule) =>
        schedule.status === "pending" || schedule.status === "partial"
      )) {
        setPaymentSelectorError("Este préstamo no tiene cuotas pendientes.");
      }
      return;
    }

    try {
      setLoadingPaymentSchedules(true);
      const response = await fetch(`/api/v1/loans/${loanId}/schedules`, {
        credentials: "include",
        cache: "no-store",
      });
      const result: LoanSchedulesResponse = await response.json();

      if (!response.ok || !result.success || !result.data) {
        throw new Error(result.message || "No fue posible consultar las cuotas.");
      }

      const schedules = result.data.schedules;
      setLoanSchedules((current) => ({ ...current, [loanId]: schedules }));

      if (!schedules.some((schedule) =>
        schedule.status === "pending" || schedule.status === "partial"
      )) {
        setPaymentSelectorError("Este préstamo no tiene cuotas pendientes.");
      }
    } catch (err) {
      setPaymentSelectorError(
        err instanceof Error ? err.message : "Error al consultar las cuotas."
      );
    } finally {
      setLoadingPaymentSchedules(false);
    }
  }

  function openPaymentForm() {
    const loan = loans.find((item) => item.id === paymentSelectorLoanId);
    const schedule = loanSchedules[paymentSelectorLoanId]?.find(
      (item) => item.id === paymentSelectorScheduleId
    );

    if (!loan || !schedule || loan.status !== "active") {
      setPaymentSelectorError("Selecciona un préstamo activo y una cuota válida.");
      return;
    }

    setShowLoanPaymentSelector(false);
    setSelectedLoanPayment({ loan, schedule });
  }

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
      {(showLoanForm || editingLoan) &&
        (account.type === "loan_liability" || account.type === "loan_receivable") && (
          <div className={styles.modalOverlay} role="presentation">
            <div
              className={styles.modalContent}
              role="dialog"
              aria-modal="true"
              aria-label={editingLoan ? "Editar préstamo" : "Registrar préstamo"}
            >
              <LoanForm
                accountId={account.id}
                accountName={account.name}
                accountType={account.type}
                currency={account.currency}
                initialLoan={editingLoan ?? undefined}
                onClose={() => {
                  setShowLoanForm(false);
                  setEditingLoan(null);
                }}
                onSuccess={() => window.location.reload()}
              />
            </div>
          </div>
        )}

      {showLoanPaymentSelector && (
        <div className={styles.modalOverlay} role="presentation">
          <div
            className={styles.modalContent}
            role="dialog"
            aria-modal="true"
            aria-labelledby="loan-payment-selector-title"
          >
            <div className={styles.selectorHeader}>
              <div>
                <p className={styles.eyebrow}>Gestión de préstamos</p>
                <h2 id="loan-payment-selector-title">Registrar pago</h2>
                <p>Selecciona el préstamo y la cuota que deseas pagar.</p>
              </div>
              <Button
                type="button"
                onClick={() => setShowLoanPaymentSelector(false)}
              >
                Cerrar
              </Button>
            </div>

            <div className={styles.selectorField}>
              <label htmlFor="payment-loan-select">Préstamo</label>
              <select
                id="payment-loan-select"
                value={paymentSelectorLoanId}
                onChange={(event) => void handlePaymentLoanChange(event.target.value)}
                disabled={loadingPaymentSchedules}
              >
                <option value="">Selecciona un préstamo</option>
                {loans
                  .filter((loan) => loan.status === "active")
                  .map((loan) => (
                    <option key={loan.id} value={loan.id}>
                      {loan.name} · {loan.counterparty}
                    </option>
                  ))}
              </select>
            </div>

            {paymentSelectorLoanId && (
              <div className={styles.selectorField}>
                <label htmlFor="payment-schedule-select">Cuota</label>
                {loadingPaymentSchedules ? (
                  <p className={styles.state}>Cargando cuotas...</p>
                ) : (
                  <select
                    id="payment-schedule-select"
                    value={paymentSelectorScheduleId}
                    onChange={(event) => setPaymentSelectorScheduleId(event.target.value)}
                    disabled={!(loanSchedules[paymentSelectorLoanId] ?? []).some(
                      (schedule) => schedule.status === "pending" || schedule.status === "partial"
                    )}
                  >
                    <option value="">Selecciona una cuota</option>
                    {(loanSchedules[paymentSelectorLoanId] ?? [])
                      .filter((schedule) =>
                        schedule.status === "pending" || schedule.status === "partial"
                      )
                      .map((schedule) => (
                        <option key={schedule.id} value={schedule.id}>
                          Cuota {schedule.installmentNumber} · {formatDate(schedule.dueDate)} ·{" "}
                          {SCHEDULE_STATUS_LABELS[schedule.status]}
                        </option>
                      ))}
                  </select>
                )}
              </div>
            )}

            {paymentSelectorError && (
              <p className={styles.error} role="alert">{paymentSelectorError}</p>
            )}

            <div className={styles.selectorActions}>
              <Button
                type="button"
                onClick={() => setShowLoanPaymentSelector(false)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                className={styles.purchaseButton}
                disabled={
                  loadingPaymentSchedules ||
                  !paymentSelectorLoanId ||
                  !paymentSelectorScheduleId
                }
                onClick={openPaymentForm}
              >
                Continuar
              </Button>
            </div>
          </div>
        </div>
      )}

      {selectedLoanPayment && (
        <div className={styles.modalOverlay} role="presentation">
          <div
            className={styles.modalContent}
            role="dialog"
            aria-modal="true"
            aria-label="Registrar pago de cuota"
          >
            <LoanPaymentForm
              loan={selectedLoanPayment.loan}
              schedule={selectedLoanPayment.schedule}
              onClose={() => setSelectedLoanPayment(null)}
              onSuccess={() => window.location.reload()}
            />
          </div>
        </div>
      )}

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

      {(account.type === "loan_liability" || account.type === "loan_receivable") && (
        <section className={styles.loansSection}>
          <div className={styles.historyHeader}>
            <div>
              <h2>Préstamos asociados</h2>
              <p>{loans.length} {loans.length === 1 ? "préstamo registrado" : "préstamos registrados"}</p>
            </div>
            <div className={styles.loanSectionActions}>
              {account.status === "active" && loans.some((loan) => loan.status === "active") && (
                <Button
                  type="button"
                  className={styles.purchaseButton}
                  onClick={() => {
                    setPaymentSelectorLoanId("");
                    setPaymentSelectorScheduleId("");
                    setPaymentSelectorError("");
                    setShowLoanPaymentSelector(true);
                  }}
                >
                  Registrar pago
                </Button>
              )}
              {account.status === "active" && (
                <Button
                  type="button"
                  className={styles.purchaseButton}
                  onClick={() => setShowLoanForm(true)}
                >
                  Registrar préstamo
                </Button>
              )}
            </div>
          </div>

          {loansError && <p className={styles.error}>{loansError}</p>}
          {loanCancellationError && (
            <p className={styles.error} role="alert">{loanCancellationError}</p>
          )}
          {loadingLoans ? (
            <div className={styles.state}>Cargando préstamos...</div>
          ) : loans.length === 0 ? (
            <div className={styles.empty}>No hay préstamos asociados a esta cuenta.</div>
          ) : (
            <div className={styles.loansList}>
              {loans.map((loan) => {
                const isExpanded = expandedLoanId === loan.id;
                const schedules = loanSchedules[loan.id] ?? [];

                return (
                  <article className={styles.loanCard} key={loan.id}>
                    <div className={styles.loanCardHeader}>
                      <div className={styles.loanTitle}>
                        <h3>{loan.name}</h3>
                        <p>{loan.counterparty}</p>
                      </div>
                      <span className={`${styles.loanStatus} ${styles[`loanStatus_${loan.status}`]}`}>
                        {LOAN_STATUS_LABELS[loan.status]}
                      </span>
                    </div>

                    <dl className={styles.loanDetails}>
                      <div>
                        <dt>Capital inicial</dt>
                        <dd>{formatAmount(loan.principalMinor, loan.currency)}</dd>
                      </div>
                      <div>
                        <dt>Capital pendiente</dt>
                        <dd>{formatAmount(loan.outstandingPrincipalMinor, loan.currency)}</dd>
                      </div>
                      <div>
                        <dt>Tasa E.A.</dt>
                        <dd>{loan.interestRate}%</dd>
                      </div>
                      <div>
                        <dt>Frecuencia</dt>
                        <dd>{PAYMENT_FREQUENCY_LABELS[loan.paymentFrequency]}</dd>
                      </div>
                      <div>
                        <dt>Amortización</dt>
                        <dd>{loan.amortizationMethod === "french" ? "Cuota fija (francés)" : "Capital variable"}</dd>
                      </div>
                      <div>
                        <dt>Cuotas pactadas</dt>
                        <dd>{loan.installmentCount ?? "No definido"}</dd>
                      </div>
                    </dl>

                    <div className={styles.loanCardActions}>
                      {loan.status === "active" && account.status === "active" && (
                        <Button
                          type="button"
                          onClick={() => {
                            setShowLoanForm(false);
                            setEditingLoan(loan);
                          }}
                        >
                          Editar préstamo
                        </Button>
                      )}
                      {loan.status === "active" &&
                        account.status === "active" &&
                        loan.origin === "new_disbursement" &&
                        loan.outstandingPrincipalMinor === loan.principalMinor && (
                          <Button
                            type="button"
                            className={styles.cancelLoanButton}
                            disabled={cancellingLoanId !== null}
                            onClick={() => void handleCancelLoan(loan)}
                          >
                            {cancellingLoanId === loan.id ? "Cancelando..." : "Cancelar préstamo"}
                          </Button>
                        )}
                      <Button
                        type="button"
                        disabled={cancellingLoanId === loan.id}
                        onClick={() => void toggleLoanSchedule(loan.id)}
                      >
                        {isExpanded ? "Ocultar cronograma" : "Consultar cronograma"}
                      </Button>
                    </div>

                    {isExpanded && (
                      <div className={styles.scheduleSection}>
                        {scheduleErrors[loan.id] && (
                          <p className={styles.error}>{scheduleErrors[loan.id]}</p>
                        )}
                        {loadingSchedules[loan.id] ? (
                          <div className={styles.state}>Cargando cronograma...</div>
                        ) : schedules.length === 0 ? (
                          <div className={styles.empty}>Este préstamo no tiene cuotas en su cronograma vigente.</div>
                        ) : (
                          <div className={styles.tableWrapper}>
                            <table className={styles.table}>
                              <thead>
                                <tr>
                                  <th>Cuota</th>
                                  <th>Vencimiento</th>
                                  <th>Capital</th>
                                  <th>Intereses</th>
                                  <th>Otros cargos</th>
                                  <th>Total programado</th>
                                  <th>Total pagado</th>
                                  <th>Saldo posterior</th>
                                  <th>Estado</th>
                                </tr>
                              </thead>
                              <tbody>
                                {schedules.map((schedule) => {
                                  const scheduledTotal = schedule.principalMinor + schedule.interestMinor + schedule.otherChargesMinor;
                                  const paidTotal = schedule.principalPaidMinor + schedule.interestPaidMinor + schedule.otherChargesPaidMinor;

                                  return (
                                    <tr key={schedule.id}>
                                      <td>{schedule.installmentNumber}</td>
                                      <td>{formatDate(schedule.dueDate)}</td>
                                      <td>{formatAmount(schedule.principalMinor, loan.currency)}</td>
                                      <td>{formatAmount(schedule.interestMinor, loan.currency)}</td>
                                      <td>{formatAmount(schedule.otherChargesMinor, loan.currency)}</td>
                                      <td>{formatAmount(scheduledTotal, loan.currency)}</td>
                                      <td>{formatAmount(paidTotal, loan.currency)}</td>
                                      <td>{formatAmount(schedule.balanceAfterMinor, loan.currency)}</td>
                                      <td>
                                        <span className={`${styles.loanStatus} ${styles[`scheduleStatus_${schedule.status}`]}`}>
                                          {SCHEDULE_STATUS_LABELS[schedule.status]}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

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
                        <span
                          className={`${styles.transactionStatus} ${
                            transaction.reversed
                              ? styles.transactionStatus_reversed
                              : transaction.status === "confirmed"
                                ? styles.transactionStatus_confirmed
                                : transaction.status === "pending"
                                  ? styles.transactionStatus_pending
                                  : styles.transactionStatus_cancelled
                          }`}
                        >
                          {transaction.reversed
                            ? "Revertido"
                            : transaction.status === "confirmed"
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