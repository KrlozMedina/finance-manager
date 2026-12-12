"use client";

import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";

import { formatCurrency, toMinorUnits } from "@/lib/currency/currency";
import Button from "@/components/ui/Button";
import {
  generateFrenchAmortizationSchedule,
  generateVariablePrincipalSchedule,
} from "@/modules/loans/loan-amortization.service";
import styles from "./LoanForm.module.scss";

type LoanType = "payable" | "receivable";
type LoanOrigin = "new_disbursement" | "existing_balance";
type AmortizationMethod = "french" | "variable_principal";
type PaymentFrequency = "weekly" | "biweekly" | "monthly" | "quarterly";

interface AccountOption {
  id: string;
  name: string;
  type: string;
  currency: string;
  status: string;
}

interface AccountsResponse {
  success: boolean;
  message?: string;
  data?: AccountOption[];
}

interface EditableLoan {
  id: string;
  name: string;
  counterparty: string;
  notes?: string | null;
}

interface LoanFormProps {
  accountId: string;
  accountName: string;
  accountType: "loan_liability" | "loan_receivable";
  currency: string;
  initialLoan?: EditableLoan;
  onClose: () => void;
  onSuccess: () => void;
}

const CASH_ACCOUNT_TYPES = ["bank", "savings", "cash", "digital_wallet"];

const FREQUENCY_LABELS: Record<PaymentFrequency, string> = {
  weekly: "Semanal",
  biweekly: "Quincenal",
  monthly: "Mensual",
  quarterly: "Trimestral",
};

function getLocalDate(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );

  return `${values.year}-${values.month}-${values.day}`;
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

/** Convierte una hora local de Colombia al instante UTC correspondiente. */
function toBogotaISOString(value: string): string {
  return new Date(`${value}:00-05:00`).toISOString();
}

/** Conserva las fechas de calendario sin introducir un cambio de día en Colombia. */
function toIsoDate(value: string): string {
  return new Date(`${value}T12:00:00.000Z`).toISOString();
}

export default function LoanForm({
  accountId,
  accountName,
  accountType,
  currency,
  initialLoan,
  onClose,
  onSuccess,
}: LoanFormProps) {
  const isEditing = Boolean(initialLoan);
  const loanType: LoanType =
    accountType === "loan_liability" ? "payable" : "receivable";

  const [origin, setOrigin] = useState<LoanOrigin>("new_disbursement");
  const [name, setName] = useState(initialLoan?.name ?? "");
  const [counterparty, setCounterparty] = useState(initialLoan?.counterparty ?? "");
  const [principal, setPrincipal] = useState("");
  const [interestRate, setInterestRate] = useState("0");
  const [startDateTime, setStartDateTime] = useState(getBogotaDateTime);
  const [dueDate, setDueDate] = useState("");
  const [amortizationMethod, setAmortizationMethod] =
    useState<AmortizationMethod>("french");
  const [paymentFrequency, setPaymentFrequency] =
    useState<PaymentFrequency>("monthly");
  const [installmentCount, setInstallmentCount] = useState("12");
  const [firstPaymentDate, setFirstPaymentDate] = useState(getLocalDate());
  const [principalPayments, setPrincipalPayments] = useState<string[]>([]);
  const [disbursementAccountId, setDisbursementAccountId] = useState("");
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [accountsError, setAccountsError] = useState("");
  const [notes, setNotes] = useState(initialLoan?.notes ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const count = Number(installmentCount);
  const hasSchedule =
    Number.isSafeInteger(count) && count > 0 && count <= 600 &&
    Boolean(firstPaymentDate);
  const isVariable = amortizationMethod === "variable_principal";

  const eligibleAccounts = useMemo(
    () =>
      accounts.filter(
        (account) =>
          account.id !== accountId &&
          account.status === "active" &&
          CASH_ACCOUNT_TYPES.includes(account.type) &&
          account.currency === currency
      ),
    [accounts, accountId, currency]
  );

  useEffect(() => {
    if (isEditing || origin !== "new_disbursement") return;

    const controller = new AbortController();

    async function loadAccounts() {
      try {
        setLoadingAccounts(true);
        setAccountsError("");

        const response = await fetch("/api/v1/accounts/summary", {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });
        const result: AccountsResponse = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(result.message || "No fue posible consultar las cuentas.");
        }

        setAccounts(result.data ?? []);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        setAccountsError(
          err instanceof Error ? err.message : "Error al consultar las cuentas."
        );
      } finally {
        if (!controller.signal.aborted) setLoadingAccounts(false);
      }
    }

    void loadAccounts();
    return () => controller.abort();
  }, [origin, isEditing]);


  const principalMinor = useMemo(() => {
    try {
      return toMinorUnits(principal.trim(), currency);
    } catch {
      return 0;
    }
  }, [principal, currency]);

  const variablePrincipalMinor = useMemo(() => {
    try {
      return principalPayments.map((value) => toMinorUnits(value.trim(), currency));
    } catch {
      return [];
    }
  }, [principalPayments, currency]);

  const variableTotal = variablePrincipalMinor.reduce(
    (total, amount) => total + amount,
    0
  );

  const preview = useMemo(() => {
    if (!hasSchedule || principalMinor <= 0) return [];

    try {
      const input = {
        principalMinor,
        interestRateEa: interestRate,
        installmentCount: count,
        paymentFrequency,
        firstPaymentDate: new Date(toIsoDate(firstPaymentDate)),
      };

      if (isVariable) {
        if (
          variablePrincipalMinor.length !== count ||
          variableTotal !== principalMinor
        ) {
          return [];
        }

        return generateVariablePrincipalSchedule({
          ...input,
          principalPaymentsMinor: variablePrincipalMinor,
        });
      }

      return generateFrenchAmortizationSchedule(input);
    } catch {
      return [];
    }
  }, [
    hasSchedule,
    principalMinor,
    interestRate,
    paymentFrequency,
    count,
    isVariable,
    variablePrincipalMinor,
    variableTotal,
    firstPaymentDate,
  ]);

  function handleAmortizationMethodChange(value: AmortizationMethod) {
    setAmortizationMethod(value);

    if (value === "variable_principal" && hasSchedule) {
      setPrincipalPayments((current) =>
        Array.from({ length: count }, (_, index) => current[index] ?? "")
      );
    }
  }

  function handleInstallmentCountChange(value: string) {
    setInstallmentCount(value);
    const nextCount = Number(value);

    if (Number.isSafeInteger(nextCount) && nextCount > 0 && nextCount <= 600) {
      setPrincipalPayments((current) =>
        Array.from({ length: nextCount }, (_, index) => current[index] ?? "")
      );
    }
  }

  function updatePrincipalPayment(index: number, value: string) {
    setPrincipalPayments((current) =>
      current.map((item, itemIndex) => (itemIndex === index ? value : item))
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    try {
      if (name.trim().length < 2) {
        throw new Error("El nombre debe tener al menos 2 caracteres.");
      }
      if (!counterparty.trim()) {
        throw new Error("Indica la persona o entidad relacionada.");
      }

      if (!isEditing) {
        if (!Number.isSafeInteger(principalMinor) || principalMinor <= 0) {
          throw new Error("El capital debe ser mayor que cero.");
        }
        if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(interestRate) ||
            !Number.isFinite(Number(interestRate)) ||
            Number(interestRate) >= 1000) {
          throw new Error("La tasa E.A. no es válida.");
        }
        if (!startDateTime || Number.isNaN(new Date(`${startDateTime}:00-05:00`).getTime())) {
          throw new Error("Selecciona una fecha y hora de inicio válidas.");
        }

        if (origin === "new_disbursement" && !disbursementAccountId) {
          throw new Error("Selecciona la cuenta donde se registrará el desembolso.");
        }

        if (hasSchedule) {
          if (!firstPaymentDate) {
            throw new Error("Selecciona la fecha de la primera cuota.");
          }
          if (firstPaymentDate < startDateTime.slice(0, 10)) {
            throw new Error("La primera cuota no puede ser anterior al inicio del préstamo.");
          }
          if (
            isVariable &&
            (variablePrincipalMinor.length !== count ||
              variablePrincipalMinor.some((amount) => !Number.isSafeInteger(amount) || amount <= 0))
          ) {
            throw new Error("Debes indicar un abono de capital positivo para cada cuota.");
          }
          if (isVariable && variableTotal !== principalMinor) {
            throw new Error("La suma de los abonos de capital debe coincidir con el capital inicial.");
          }
        } else if (installmentCount.trim()) {
          throw new Error("El número de cuotas debe ser un entero entre 1 y 600.");
        }

        if (dueDate && hasSchedule && preview.length > 0) {
          const lastDate = preview[preview.length - 1].dueDate;
          if (lastDate > new Date(`${dueDate}T23:59:59.999Z`)) {
            throw new Error("La última cuota supera la fecha de vencimiento.");
          }
        }
      }

      setSubmitting(true);

      const payload = isEditing
        ? {
            name: name.trim(),
            counterparty: counterparty.trim(),
            notes: notes.trim() || null,
          }
        : {
            type: loanType,
            origin,
            name: name.trim(),
            counterparty: counterparty.trim(),
            accountId,
            ...(origin === "new_disbursement" ? { disbursementAccountId } : {}),
            principalMinor,
            currency,
            interestRate,
            amortizationMethod,
            paymentFrequency,
            ...(hasSchedule
              ? {
                  installmentCount: count,
                  firstPaymentDate: toIsoDate(firstPaymentDate),
                  ...(isVariable ? { principalPaymentsMinor: variablePrincipalMinor } : {}),
                }
              : {}),
            startDate: toBogotaISOString(startDateTime),
            ...(dueDate ? { dueDate: toIsoDate(dueDate) } : {}),
            notes: notes.trim() || null,
          };

      const response = await fetch(
        isEditing ? `/api/v1/loans/${initialLoan!.id}` : "/api/v1/loans",
        {
          method: isEditing ? "PATCH" : "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message ||
            (isEditing ? "No fue posible actualizar el préstamo." : "No fue posible crear el préstamo.")
        );
      }

      onSuccess();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Ocurrió un error al crear el préstamo."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>{isEditing ? "Editar registro financiero" : "Nuevo registro financiero"}</p>
          <h2>{isEditing ? "Editar préstamo" : loanType === "payable" ? "Registrar préstamo por pagar" : "Registrar préstamo por cobrar"}</h2>
          <p>Cuenta asociada: <strong>{accountName}</strong> · {currency}</p>
        </div>
      </header>

      <div className={styles.fields}>
        <section className={styles.section}>
          <h3>Información general</h3>
          <div className={styles.grid}>
            <div className={styles.field}>
              <label htmlFor="loan-name">Nombre del préstamo</label>
              <input
                id="loan-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ej. Crédito de vehículo"
                maxLength={120}
                required
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="loan-counterparty">
                {loanType === "payable" ? "Entidad o persona acreedora" : "Persona o entidad deudora"}
              </label>
              <input
                id="loan-counterparty"
                value={counterparty}
                onChange={(event) => setCounterparty(event.target.value)}
                placeholder="Ej. Banco o nombre"
                maxLength={120}
                required
              />
            </div>
          </div>

          {!isEditing && (
          <>
          <div className={styles.field}>
            <label htmlFor="loan-origin">Origen del préstamo</label>
            <select
              id="loan-origin"
              value={origin}
              onChange={(event) => setOrigin(event.target.value as LoanOrigin)}
            >
              <option value="new_disbursement">Nuevo desembolso</option>
              <option value="existing_balance">Saldo existente</option>
            </select>
            <small>
              {origin === "new_disbursement"
                ? "Se registrará el movimiento del desembolso en el Ledger."
                : "Solo se registrará el préstamo; no se generará un nuevo movimiento de dinero."}
            </small>
          </div>

          {origin === "new_disbursement" && (
            <div className={styles.field}>
              <label htmlFor="loan-disbursement-account">Cuenta donde recibes o entregas el dinero</label>
              <select
                id="loan-disbursement-account"
                value={disbursementAccountId}
                onChange={(event) => setDisbursementAccountId(event.target.value)}
                disabled={loadingAccounts || eligibleAccounts.length === 0}
                required
              >
                <option value="">
                  {loadingAccounts ? "Cargando cuentas..." : "Selecciona una cuenta"}
                </option>
                {eligibleAccounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name} · {account.currency}
                  </option>
                ))}
              </select>
              {accountsError && <small className={styles.errorText}>{accountsError}</small>}
              {!loadingAccounts && !accountsError && eligibleAccounts.length === 0 && (
                <small>No hay cuentas activas compatibles con la moneda {currency}.</small>
              )}
            </div>
          )}
          </>
          )}
        </section>

        {!isEditing && (
        <>
        <section className={styles.section}>
          <h3>Condiciones financieras</h3>
          <div className={styles.grid}>
            <div className={styles.field}>
              <label htmlFor="loan-principal">Capital inicial ({currency})</label>
              <input
                id="loan-principal"
                type="text"
                inputMode="decimal"
                value={principal}
                onChange={(event) => setPrincipal(event.target.value)}
                placeholder="Ej. 15000000"
                required
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="loan-rate">Tasa efectiva anual (%)</label>
              <input
                id="loan-rate"
                type="number"
                min="0"
                max="999.999"
                step="0.0001"
                value={interestRate}
                onChange={(event) => setInterestRate(event.target.value)}
                required
              />
            </div>
          </div>
          <div className={styles.grid}>
            <div className={styles.field}>
              <label htmlFor="loan-start-date">Fecha y hora de inicio</label>
              <input
                id="loan-start-date"
                type="datetime-local"
                value={startDateTime}
                onChange={(event) => setStartDateTime(event.target.value)}
                required
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="loan-due-date">Fecha de vencimiento (opcional)</label>
              <input
                id="loan-due-date"
                type="date"
                min={startDateTime.slice(0, 10) || undefined}
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </div>
          </div>
        </section>

        <section className={styles.section}>
          <div>
            <h3>Plan de amortización</h3>
            <p>Configura las cuotas para generar el cronograma. Puedes dejar el plazo vacío si aún no está definido.</p>
          </div>
          <div className={styles.grid}>
            <div className={styles.field}>
              <label htmlFor="loan-amortization">Método</label>
              <select
                id="loan-amortization"
                value={amortizationMethod}
                onChange={(event) =>
                  handleAmortizationMethodChange(
                    event.target.value as AmortizationMethod
                  )
                }
              >
                <option value="french">Cuota fija (francés)</option>
                <option value="variable_principal">Capital variable</option>
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="loan-frequency">Frecuencia de pago</label>
              <select
                id="loan-frequency"
                value={paymentFrequency}
                onChange={(event) => setPaymentFrequency(event.target.value as PaymentFrequency)}
              >
                {Object.entries(FREQUENCY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
          </div>
          <div className={styles.grid}>
            <div className={styles.field}>
              <label htmlFor="loan-installments">Número de cuotas</label>
              <input
                id="loan-installments"
                type="number"
                min="1"
                max="600"
                step="1"
                value={installmentCount}
                onChange={(event) => handleInstallmentCountChange(event.target.value)}
                placeholder="Ej. 24"
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="loan-first-payment">Fecha de primera cuota</label>
              <input
                id="loan-first-payment"
                type="date"
                min={startDateTime.slice(0, 10) || undefined}
                value={firstPaymentDate}
                onChange={(event) => setFirstPaymentDate(event.target.value)}
                disabled={!installmentCount}
              />
            </div>
          </div>

          {isVariable && hasSchedule && (
            <div className={styles.variablePayments}>
              <div>
                <h4>Abono a capital por cuota</h4>
                <p>La suma debe ser igual al capital inicial: {formatCurrency(principalMinor, currency)}.</p>
              </div>
              <div className={styles.paymentGrid}>
                {principalPayments.map((value, index) => (
                  <div className={styles.field} key={index}>
                    <label htmlFor={`loan-principal-payment-${index}`}>
                      Cuota {index + 1} ({currency})
                    </label>
                    <input
                      id={`loan-principal-payment-${index}`}
                      type="text"
                      inputMode="decimal"
                      value={value}
                      onChange={(event) => updatePrincipalPayment(index, event.target.value)}
                      placeholder="0"
                    />
                  </div>
                ))}
              </div>
              <p className={variableTotal === principalMinor ? styles.validText : styles.errorText}>
                Total de capital: {formatCurrency(variableTotal, currency)}
                {variableTotal === principalMinor ? " · Correcto" : " · No coincide con el capital"}
              </p>
            </div>
          )}

          {hasSchedule && preview.length > 0 && (
            <div className={styles.preview}>
              <h4>Vista previa del cronograma</h4>
              <div className={styles.previewSummary}>
                <span>{count} cuotas</span>
                <span>{FREQUENCY_LABELS[paymentFrequency]}</span>
                <span>{amortizationMethod === "french" ? "Cuota fija" : "Capital variable"}</span>
              </div>
              <div className={styles.previewTable}>
                <table>
                  <thead>
                    <tr>
                      <th>Cuota</th>
                      <th>Vencimiento</th>
                      <th>Capital</th>
                      <th>Interés</th>
                      <th>Total</th>
                      <th>Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((item) => (
                      <tr key={item.installmentNumber}>
                        <td>{item.installmentNumber}</td>
                        <td>{item.dueDate.toLocaleDateString()}</td>
                        <td>{formatCurrency(item.principalMinor, currency)}</td>
                        <td>{formatCurrency(item.interestMinor, currency)}</td>
                        <td>{formatCurrency(item.totalPaymentMinor, currency)}</td>
                        <td>{formatCurrency(item.balanceAfterMinor, currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>

        </>
        )}

        <section className={styles.section}>
          <h3>Notas</h3>
          <div className={styles.field}>
            <label htmlFor="loan-notes">Observaciones (opcional)</label>
            <textarea
              id="loan-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="Condiciones adicionales del préstamo..."
            />
          </div>
        </section>
      </div>

      {error && <p className={styles.error} role="alert">{error}</p>}

      <footer className={styles.actions}>
        <Button type="button" onClick={onClose} disabled={submitting}>
          Cancelar
        </Button>
        <Button type="submit" disabled={submitting || (!isEditing && origin === "new_disbursement" && (loadingAccounts || eligibleAccounts.length === 0))}>
          {submitting ? "Guardando..." : isEditing ? "Guardar cambios" : "Crear préstamo"}
        </Button>
      </footer>
    </form>
  );
}
