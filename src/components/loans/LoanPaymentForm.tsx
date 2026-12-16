
"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";

import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import {
  formatCurrency,
  fromMinorUnits,
  getCurrencyExponent,
  toMinorUnits,
} from "@/lib/currency/currency";
import styles from "./LoanPaymentForm.module.scss";

interface Loan {
  id: string;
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


const PAYMENT_ACCOUNT_TYPES = [
  "bank",
  "savings",
  "cash",
  "digital_wallet",
];

/**
 * Los inputs pueden quedar temporalmente vacíos durante la edición.
 * Se interpretan como cero; los valores inválidos se validan al guardar.
 */
function parseMinorUnits(value: string, currency: string): number {
  if (value.trim() === "") return 0;

  try {
    return toMinorUnits(value, currency);
  } catch {
    return Number.NaN;
  }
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

function InfoTip({ id, text }: { id: string; text: string }) {
  const [open, setOpen] = useState(false);

  return (
    <span className={styles.infoTooltip} data-open={open}>
      <button
        type="button"
        className={styles.infoButton}
        aria-label="Más información"
        aria-expanded={open}
        aria-describedby={id}
        onClick={() => setOpen((current) => !current)}
        onBlur={(event) => {
          if (!event.currentTarget.parentElement?.contains(event.relatedTarget)) {
            setOpen(false);
          }
        }}
      >
        i
      </button>
      <span className={styles.tooltipContent} id={id} role="tooltip">
        {text}
      </span>
    </span>
  );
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
  const pendingPrincipal =
    schedule.principalMinor - schedule.principalPaidMinor;
  const pendingInterest =
    schedule.interestMinor - schedule.interestPaidMinor;
  const pendingCharges =
    schedule.otherChargesMinor - schedule.otherChargesPaidMinor;

  const [accounts, setAccounts] = useState<AccountOption[]>([]);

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
  const [extraCharges, setExtraCharges] = useState("0");

  const [notes, setNotes] = useState("");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [showInfoNotice, setShowInfoNotice] = useState(true);

  const availableAccounts = useMemo(
    () =>
      accounts.filter(
        (account) =>
          PAYMENT_ACCOUNT_TYPES.includes(account.type) &&
          account.currency === loan.currency
      ),
    [accounts, loan.currency]
  );


  const principalMinor = parseMinorUnits(principal, loan.currency);
  const interestMinor = parseMinorUnits(interest, loan.currency);
  const otherChargesMinor = parseMinorUnits(otherCharges, loan.currency);
  const extraChargesMinor = parseMinorUnits(extraCharges, loan.currency);

  const totalMinor =
    principalMinor + interestMinor + otherChargesMinor + extraChargesMinor;

  const hasInvalidAmounts =
    !Number.isSafeInteger(principalMinor) ||
    !Number.isSafeInteger(interestMinor) ||
    !Number.isSafeInteger(otherChargesMinor) ||
    !Number.isSafeInteger(extraChargesMinor);

  useEffect(() => {
    const controller = new AbortController();

    async function loadOptions() {
      try {
        setLoading(true);
        setError("");

        const accountsResponse = await fetch(
          "/api/v1/accounts/summary",
          {
            credentials: "include",
            cache: "no-store",
            signal: controller.signal,
          }
        );

        const accountsResult: AccountsResponse =
          await accountsResponse.json();

        if (!accountsResponse.ok || !accountsResult.success) {
          throw new Error(
            accountsResult.message ||
              "No fue posible consultar las cuentas."
          );
        }

        const loadedAccounts = accountsResult.data ?? [];

        setAccounts(loadedAccounts);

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
  }, [loan.currency]);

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
      extraChargesMinor < 0 ||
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
              },
              ...(extraChargesMinor > 0
                ? [
                    {
                      allocationType: "other_charge",
                      principalMinor: 0,
                      interestMinor: 0,
                      otherChargesMinor: extraChargesMinor,
                    },
                  ]
                : []),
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

      {showInfoNotice && (
        <aside className={styles.infoNotice} aria-label="Información sobre los cargos">
          <span aria-hidden="true">ⓘ</span>
          <div>
            <p>
              <strong>¿Cuál es la diferencia?</strong> Los otros cargos son los
              valores incluidos en el cronograma del préstamo; los cargos
              extraordinarios son cobros adicionales que no estaban previstos.
            </p>
          </div>
          <button
            type="button"
            className={styles.noticeDismiss}
            onClick={() => setShowInfoNotice(false)}
            aria-label="Cerrar aviso informativo"
          >
            ×
          </button>
        </aside>
      )}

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
        <p role="status">Cargando cuentas...</p>
      ) : (
        <>
          <div className={styles.field}>
            <Select
              id="loan-payment-account"
              label="Cuenta desde donde realizaste el pago"
              value={paymentAccountId}
              onChange={setPaymentAccountId}
              disabled={submitting || availableAccounts.length === 0}
              required
              placeholder="Selecciona una cuenta"
              options={availableAccounts.map((account) => ({
                value: account.id,
                label: `${account.name} · ${formatCurrency(
                  account.balanceMinor,
                  account.currency
                )}`,
              }))}
              helperText={
                availableAccounts.length === 0
                  ? `No hay cuentas activas en ${loan.currency} disponibles para registrar este pago.`
                  : undefined
              }
            />
          </div>

          <div className={styles.field}>
            <Input
              id="loan-payment-date"
              label="Fecha y hora del pago"
              type="datetime-local"
              value={paymentDateTime}
              onChange={(event) => setPaymentDateTime(event.target.value)}
              disabled={submitting}
              required
              fullWidth
            />
          </div>

          <div className={styles.field}>
            <Input
              id="loan-payment-principal"
              label="Capital"
              type="number"
              min="0"
              max={pendingPrincipal / factor}
              step={1 / factor}
              value={principal}
              onChange={(event) => setPrincipal(event.target.value)}
              disabled={submitting}
              required
              fullWidth
            />
          </div>

          <div className={styles.field}>
            <Input
              id="loan-payment-interest"
              label="Intereses"
              type="number"
              min="0"
              max={pendingInterest / factor}
              step={1 / factor}
              value={interest}
              onChange={(event) => setInterest(event.target.value)}
              disabled={submitting}
              required
              fullWidth
            />
          </div>


          <div className={styles.field}>
            <div className={styles.fieldLabel}>
              <label id="loan-payment-charges-label" htmlFor="loan-payment-charges">
                Otros cargos
              </label>
              <InfoTip
                id="loan-payment-charges-info"
                text="Cargos establecidos originalmente en el cronograma del préstamo, como seguros o comisiones contractuales. No puede registrarse más que el saldo pendiente de este concepto."
              />
            </div>
            <Input
              id="loan-payment-charges"
              type="number"
              min="0"
              max={pendingCharges / factor}
              step={1 / factor}
              value={otherCharges}
              onChange={(event) => setOtherCharges(event.target.value)}
              disabled={submitting}
              required
              aria-labelledby="loan-payment-charges-label"
              fullWidth
            />
          </div>


          <div className={styles.field}>
            <div className={styles.fieldLabel}>
              <label
                id="loan-payment-extra-charges-label"
                htmlFor="loan-payment-extra-charges"
              >
                Cargos extraordinarios (opcional)
              </label>
              <InfoTip
                id="loan-payment-extra-charges-info"
                text="Cobros adicionales que no estaban contemplados en el cronograma, como penalizaciones o gastos de cobranza. Se registran por separado y no modifican los cargos pendientes de la cuota."
              />
            </div>
            <Input
              id="loan-payment-extra-charges"
              type="number"
              min="0"
              step={1 / factor}
              value={extraCharges}
              onChange={(event) => setExtraCharges(event.target.value)}
              disabled={submitting}
              aria-labelledby="loan-payment-extra-charges-label"
              fullWidth
            />
          </div>

          <div className={styles.field}>
            <Textarea
              id="loan-payment-notes"
              label="Notas (opcional)"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={1000}
              rows={3}
              disabled={submitting}
              fullWidth
              placeholder="Agrega una observación sobre el pago..."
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
