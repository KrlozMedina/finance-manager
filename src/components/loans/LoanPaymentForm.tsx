
"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";

import Button from "@/components/ui/Button";
import {
  formatCurrency,
  fromMinorUnits,
  getCurrencyExponent,
  toMinorUnits,
} from "@/lib/currency/currency";
import styles from "./LoanPaymentForm.module.scss";

type LoanType = "payable" | "receivable";

interface Loan {
  id: string;
  type: LoanType;
  name: string;
  currency: string;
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
}

interface AccountOption {
  id: string;
  name: string;
  type: string;
  currency: string;
  balanceMinor: number;
}

interface CategoryOption {
  id: string;
  name: string;
  type: "income" | "expense";
  status: "active" | "archived";
  children: CategoryOption[];
}

interface Props {
  loan: Loan;
  schedule: LoanSchedule;
  onClose: () => void;
  onSuccess: () => void;
}

interface AccountsResponse {
  success: boolean;
  message?: string;
  data?: AccountOption[];
}

interface CategoriesResponse {
  success: boolean;
  message?: string;
  data?: {
    income: CategoryOption[];
    expense: CategoryOption[];
  };
}

const PAYMENT_ACCOUNT_TYPES = [
  "bank",
  "savings",
  "cash",
  "digital_wallet",
];

function flattenCategories(
  categories: CategoryOption[]
): CategoryOption[] {
  return categories.flatMap((category) => [
    category,
    ...flattenCategories(category.children ?? []),
  ]);
}

function getBogotaDateTime(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );

  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

/**
 * Interpreta el valor de datetime-local como hora de Colombia (UTC-5)
 * y lo convierte al instante UTC que espera el backend.
 */
function toBogotaISOString(value: string): string {
  return new Date(`${value}:00-05:00`).toISOString();
}

export default function LoanPaymentForm({
  loan,
  schedule,
  onClose,
  onSuccess,
}: Props) {
  const decimals = useMemo(
    () => getCurrencyExponent(loan.currency),
    [loan.currency]
  );

  const factor = 10 ** decimals;
  const expectedCategoryType =
    loan.type === "payable" ? "expense" : "income";

  const pendingPrincipal =
    schedule.principalMinor - schedule.principalPaidMinor;
  const pendingInterest =
    schedule.interestMinor - schedule.interestPaidMinor;
  const pendingCharges =
    schedule.otherChargesMinor - schedule.otherChargesPaidMinor;

  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);

  const [paymentAccountId, setPaymentAccountId] = useState("");
  const [paymentDateTime, setPaymentDateTime] = useState(getBogotaDateTime);

  const [principal, setPrincipal] = useState(
    fromMinorUnits(pendingPrincipal, loan.currency)
  );
  const [interest, setInterest] = useState(
    fromMinorUnits(pendingInterest, loan.currency)
  );
  const [otherCharges, setOtherCharges] = useState(
    fromMinorUnits(pendingCharges, loan.currency)
  );

  const [interestCategoryId, setInterestCategoryId] = useState("");
  const [otherChargesCategoryId, setOtherChargesCategoryId] =
    useState("");
  const [notes, setNotes] = useState("");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const availableAccounts = useMemo(
    () =>
      accounts.filter(
        (account) =>
          PAYMENT_ACCOUNT_TYPES.includes(account.type) &&
          account.currency === loan.currency
      ),
    [accounts, loan.currency]
  );

  const availableCategories = useMemo(
    () =>
      flattenCategories(
        categories.filter(
          (category) =>
            category.type === expectedCategoryType &&
            category.status === "active"
        )
      ).filter((category) => category.status === "active"),
    [categories, expectedCategoryType]
  );

  const principalMinor = toMinorUnits(principal, loan.currency);
  const interestMinor = toMinorUnits(interest, loan.currency);
  const otherChargesMinor = toMinorUnits(otherCharges, loan.currency);

  const totalMinor =
    principalMinor + interestMinor + otherChargesMinor;

  const hasInvalidAmounts =
    !Number.isSafeInteger(principalMinor) ||
    !Number.isSafeInteger(interestMinor) ||
    !Number.isSafeInteger(otherChargesMinor);

  useEffect(() => {
    const controller = new AbortController();

    async function loadOptions() {
      try {
        setLoading(true);
        setError("");

        const [accountsResponse, categoriesResponse] =
          await Promise.all([
            fetch("/api/v1/accounts/summary", {
              credentials: "include",
              cache: "no-store",
              signal: controller.signal,
            }),
            fetch("/api/v1/categories?includeArchived=false", {
              credentials: "include",
              cache: "no-store",
              signal: controller.signal,
            }),
          ]);

        const [accountsResult, categoriesResult]: [
          AccountsResponse,
          CategoriesResponse,
        ] = await Promise.all([
          accountsResponse.json(),
          categoriesResponse.json(),
        ]);

        if (!accountsResponse.ok || !accountsResult.success) {
          throw new Error(
            accountsResult.message ||
              "No fue posible consultar las cuentas."
          );
        }

        if (!categoriesResponse.ok || !categoriesResult.success) {
          throw new Error(
            categoriesResult.message ||
              "No fue posible consultar las categorías."
          );
        }

        const loadedAccounts = accountsResult.data ?? [];

        setAccounts(loadedAccounts);
        setCategories(
          categoriesResult.data?.[expectedCategoryType] ?? []
        );

        const firstAvailable = loadedAccounts.find(
          (account) =>
            PAYMENT_ACCOUNT_TYPES.includes(account.type) &&
            account.currency === loan.currency
        );

        if (firstAvailable) {
          setPaymentAccountId(firstAvailable.id);
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }

        setError(
          err instanceof Error
            ? err.message
            : "No fue posible cargar los datos del formulario."
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadOptions();

    return () => controller.abort();
  }, [expectedCategoryType, loan.currency]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!paymentAccountId) {
      setError("Selecciona la cuenta desde donde realizaste el pago.");
      return;
    }

    if (
      !paymentDateTime ||
      Number.isNaN(new Date(`${paymentDateTime}:00-05:00`).getTime())
    ) {
      setError("Selecciona una fecha y hora de pago válidas.");
      return;
    }

    if (
      hasInvalidAmounts ||
      principalMinor < 0 ||
      interestMinor < 0 ||
      otherChargesMinor < 0 ||
      totalMinor <= 0
    ) {
      setError("Verifica los importes del pago.");
      return;
    }

    if (
      principalMinor > pendingPrincipal ||
      interestMinor > pendingInterest ||
      otherChargesMinor > pendingCharges
    ) {
      setError("Los importes no pueden superar los valores pendientes de la cuota.");
      return;
    }

    if (interestMinor > 0 && !interestCategoryId) {
      setError("Selecciona una categoría para los intereses.");
      return;
    }

    if (otherChargesMinor > 0 && !otherChargesCategoryId) {
      setError("Selecciona una categoría para los otros cargos.");
      return;
    }

    try {
      setSubmitting(true);

      const idempotencyKey =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const response = await fetch(
        `/api/v1/loans/${loan.id}/payments`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey,
          },
          body: JSON.stringify({
            paymentAccountId,
            paymentDate: toBogotaISOString(paymentDateTime),
            allocations: [
              {
                allocationType: "installment",
                scheduleId: schedule.id,
                principalMinor,
                interestMinor,
                otherChargesMinor,
                interestCategoryId:
                  interestMinor > 0 ? interestCategoryId : null,
                otherChargesCategoryId:
                  otherChargesMinor > 0
                    ? otherChargesCategoryId
                    : null,
              },
            ],
            notes: notes.trim() || null,
          }),
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "No fue posible registrar el pago."
        );
      }

      onSuccess();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error al registrar el pago."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Gestión de préstamos</p>
          <h2>Registrar pago de cuota</h2>
          <p>
            {loan.name} · Cuota {schedule.installmentNumber}
          </p>
        </div>

        <Button type="button" onClick={onClose} disabled={submitting}>
          Cerrar
        </Button>
      </header>

      <section className={styles.summary}>
        <div>
          <span>Vencimiento</span>
          <strong>
            {new Intl.DateTimeFormat("es-CO", {
              dateStyle: "medium",
            }).format(new Date(schedule.dueDate))}
          </strong>
        </div>
        <div>
          <span>Capital pendiente de la cuota</span>
          <strong>
            {formatCurrency(pendingPrincipal, loan.currency)}
          </strong>
        </div>
        <div>
          <span>Intereses pendientes</span>
          <strong>
            {formatCurrency(pendingInterest, loan.currency)}
          </strong>
        </div>
        <div>
          <span>Otros cargos pendientes</span>
          <strong>
            {formatCurrency(pendingCharges, loan.currency)}
          </strong>
        </div>
      </section>

      {loading ? (
        <p role="status">Cargando cuentas y categorías...</p>
      ) : (
        <>
          <div className={styles.field}>
            <label htmlFor="loan-payment-account">
              Cuenta desde donde realizaste el pago
            </label>
            <select
              id="loan-payment-account"
              value={paymentAccountId}
              onChange={(event) =>
                setPaymentAccountId(event.target.value)
              }
              disabled={submitting}
              required
            >
              <option value="">Selecciona una cuenta</option>
              {availableAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} ·{" "}
                  {formatCurrency(account.balanceMinor, account.currency)}
                </option>
              ))}
            </select>
            {availableAccounts.length === 0 && (
              <small>
                No hay cuentas activas en {loan.currency} disponibles
                para registrar este pago.
              </small>
            )}
          </div>

          <div className={styles.field}>
            <label htmlFor="loan-payment-date">Fecha y hora del pago</label>
            <input
              id="loan-payment-date"
              type="datetime-local"
              value={paymentDateTime}
              onChange={(event) => setPaymentDateTime(event.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="loan-payment-principal">Capital</label>
            <input
              id="loan-payment-principal"
              type="number"
              min="0"
              max={pendingPrincipal / factor}
              step={1 / factor}
              value={principal}
              onChange={(event) => setPrincipal(event.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="loan-payment-interest">Intereses</label>
            <input
              id="loan-payment-interest"
              type="number"
              min="0"
              max={pendingInterest / factor}
              step={1 / factor}
              value={interest}
              onChange={(event) => setInterest(event.target.value)}
              disabled={submitting}
              required
            />
          </div>

          {interestMinor > 0 && (
            <div className={styles.field}>
              <label htmlFor="loan-interest-category">
                Categoría de intereses
              </label>
              <select
                id="loan-interest-category"
                value={interestCategoryId}
                onChange={(event) =>
                  setInterestCategoryId(event.target.value)
                }
                disabled={submitting}
                required
              >
                <option value="">Selecciona una categoría</option>
                {availableCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={styles.field}>
            <label htmlFor="loan-payment-charges">Otros cargos</label>
            <input
              id="loan-payment-charges"
              type="number"
              min="0"
              max={pendingCharges / factor}
              step={1 / factor}
              value={otherCharges}
              onChange={(event) => setOtherCharges(event.target.value)}
              disabled={submitting}
              required
            />
          </div>

          {otherChargesMinor > 0 && (
            <div className={styles.field}>
              <label htmlFor="loan-charges-category">
                Categoría de otros cargos
              </label>
              <select
                id="loan-charges-category"
                value={otherChargesCategoryId}
                onChange={(event) =>
                  setOtherChargesCategoryId(event.target.value)
                }
                disabled={submitting}
                required
              >
                <option value="">Selecciona una categoría</option>
                {availableCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={styles.field}>
            <label htmlFor="loan-payment-notes">Notas (opcional)</label>
            <textarea
              id="loan-payment-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={1000}
              rows={3}
              disabled={submitting}
            />
          </div>

          <div className={styles.total}>
            <span>Total a registrar</span>
            <strong>
              {hasInvalidAmounts
                ? "Importe inválido"
                : formatCurrency(totalMinor, loan.currency)}
            </strong>
          </div>
        </>
      )}

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      <footer className={styles.actions}>
        <Button
          type="button"
          onClick={onClose}
          disabled={submitting}
        >
          Cancelar
        </Button>
        <Button
          type="submit"
          disabled={
            loading ||
            submitting ||
            availableAccounts.length === 0 ||
            hasInvalidAmounts ||
            totalMinor <= 0
          }
        >
          {submitting ? "Registrando..." : "Confirmar pago"}
        </Button>
      </footer>
    </form>
  );
}
