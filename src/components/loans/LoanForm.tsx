"use client";

import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";

import { formatCurrency, fromMinorUnits, toMinorUnits } from "@/lib/currency/currency";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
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
  otherChargesMinor?: number;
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
  const [otherCharges, setOtherCharges] = useState(
    fromMinorUnits(initialLoan?.otherChargesMinor ?? 0, currency)
  );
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

  const otherChargesMinor = useMemo(() => {
    if (otherCharges.trim() === "") return 0;
    try {
      return toMinorUnits(otherCharges.trim(), currency);
    } catch {
      return Number.NaN;
    }
  }, [otherCharges, currency]);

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
      if (!Number.isSafeInteger(otherChargesMinor) || otherChargesMinor < 0) {
        throw new Error("Los otros cargos por cuota deben ser un importe válido igual o mayor que cero.");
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
            otherChargesMinor,
          }
        : {
            type: loanType,
            origin,
            name: name.trim(),
            counterparty: counterparty.trim(),
            accountId,
            ...(origin === "new_disbursement" ? { disbursementAccountId } : {}),
            principalMinor,
            otherChargesMinor,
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
              <Input
                id="loan-name"
                label="Nombre del préstamo"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ej. Crédito de vehículo"
                maxLength={120}
                required
                fullWidth
              />
            </div>
            <div className={styles.field}>
              <Input
                id="loan-counterparty"
                label={loanType === "payable" ? "Entidad o persona acreedora" : "Persona o entidad deudora"}
                value={counterparty}
                onChange={(event) => setCounterparty(event.target.value)}
                placeholder="Ej. Banco o nombre"
                maxLength={120}
                required
                fullWidth
              />
            </div>
          </div>

          {!isEditing && (
          <>
          <div className={styles.field}>
            <Select
              id="loan-origin"
              label="Origen del préstamo"
              value={origin}
              onChange={(value) => setOrigin(value as LoanOrigin)}
              options={[
                { value: "new_disbursement", label: "Nuevo desembolso" },
                { value: "existing_balance", label: "Saldo existente" },
              ]}
            />
            <small>
              {origin === "new_disbursement"
                ? "Se registrará el movimiento del desembolso en el Ledger."
                : "Solo se registrará el préstamo; no se generará un nuevo movimiento de dinero."}
            </small>
          </div>

          {origin === "new_disbursement" && (
            <div className={styles.field}>
              <Select
                id="loan-disbursement-account"
                label="Cuenta donde recibes o entregas el dinero"
                value={disbursementAccountId}
                onChange={setDisbursementAccountId}
                disabled={loadingAccounts || eligibleAccounts.length === 0}
                required
                placeholder={loadingAccounts ? "Cargando cuentas..." : "Selecciona una cuenta"}
                options={eligibleAccounts.map((account) => ({
                  value: account.id,
                  label: `${account.name} · ${account.currency}`,
                }))}
              />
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
              <Input
                id="loan-principal"
                label={`Capital inicial (${currency})`}
                type="text"
                inputMode="decimal"
                value={principal}
                onChange={(event) => setPrincipal(event.target.value)}
                placeholder="Ej. 15000000"
                required
                fullWidth
              />
            </div>
            <div className={styles.field}>
              <Input
                id="loan-rate"
                label="Tasa efectiva anual (%)"
                type="number"
                min="0"
                max="999.999"
                step="0.0001"
                value={interestRate}
                onChange={(event) => setInterestRate(event.target.value)}
                required
                fullWidth
              />
            </div>
          </div>
          <div className={styles.grid}>
            <div className={styles.field}>
              <Input
                id="loan-start-date"
                label="Fecha y hora de inicio"
                type="datetime-local"
                value={startDateTime}
                onChange={(event) => setStartDateTime(event.target.value)}
                required
                fullWidth
              />
            </div>
            <div className={styles.field}>
              <Input
                id="loan-due-date"
                label="Fecha de vencimiento (opcional)"
                type="date"
                min={startDateTime.slice(0, 10) || undefined}
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                fullWidth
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
              <Select
                id="loan-amortization"
                label="Método"
                value={amortizationMethod}
                onChange={(value) =>
                  handleAmortizationMethodChange(value as AmortizationMethod)
                }
                options={[
                  { value: "french", label: "Cuota fija (francés)" },
                  { value: "variable_principal", label: "Capital variable" },
                ]}
              />
            </div>
            <div className={styles.field}>
              <Select
                id="loan-frequency"
                label="Frecuencia de pago"
                value={paymentFrequency}
                onChange={(value) => setPaymentFrequency(value as PaymentFrequency)}
                options={Object.entries(FREQUENCY_LABELS).map(([value, label]) => ({
                  value,
                  label,
                }))}
              />
            </div>
          </div>
          <div className={styles.grid}>
            <div className={styles.field}>
              <Input
                id="loan-installments"
                label="Número de cuotas"
                type="number"
                min="1"
                max="600"
                step="1"
                value={installmentCount}
                onChange={(event) => handleInstallmentCountChange(event.target.value)}
                placeholder="Ej. 24"
                fullWidth
              />
            </div>
            <div className={styles.field}>
              <Input
                id="loan-first-payment"
                label="Fecha de primera cuota"
                type="date"
                min={startDateTime.slice(0, 10) || undefined}
                value={firstPaymentDate}
                onChange={(event) => setFirstPaymentDate(event.target.value)}
                disabled={!installmentCount}
                fullWidth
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
                    <Input
                      id={`loan-principal-payment-${index}`}
                      label={`Cuota ${index + 1} (${currency})`}
                      type="text"
                      inputMode="decimal"
                      value={value}
                      onChange={(event) => updatePrincipalPayment(index, event.target.value)}
                      placeholder="0"
                      fullWidth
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
                      <th>Otros cargos</th>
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
                        <td>{formatCurrency(otherChargesMinor, currency)}</td>
                        <td>{formatCurrency(item.totalPaymentMinor + otherChargesMinor, currency)}</td>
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
          <h3>Otros cargos por cuota</h3>
          <div className={styles.field}>
            <Input
              id="loan-other-charges"
              label={`Otros cargos contractuales por cuota (${currency})`}
              type="text"
              inputMode="decimal"
              value={otherCharges}
              onChange={(event) => setOtherCharges(event.target.value)}
              placeholder="0"
              fullWidth
            />
            <small>
              Importe adicional incluido en cada cuota, por ejemplo seguros o comisiones contractuales.
              {isEditing
                ? " El cambio se aplicará a las cuotas pendientes y parcialmente pagadas; las cuotas pagadas y los pagos históricos se conservarán."
                : " Se incluirá en cada cuota del cronograma."}
            </small>
          </div>
        </section>

        <section className={styles.section}>
          <h3>Notas</h3>
          <div className={styles.field}>
            <Textarea
              id="loan-notes"
              label="Observaciones (opcional)"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="Condiciones adicionales del préstamo..."
              fullWidth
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
