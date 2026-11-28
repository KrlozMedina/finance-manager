"use client";

import { useState } from "react";
import type { FormEvent } from "react";

import { toMinorUnits } from "@/lib/currency/currency";
import styles from "./AccountForm.module.scss";

type AccountType =
  | "bank"
  | "savings"
  | "cash"
  | "digital_wallet"
  | "credit_card"
  | "loan_liability"
  | "loan_receivable";

type Visibility = "private" | "shared";

interface CreatedAccount {
  id: string;
  name: string;
  type: AccountType;
  currency: string;
}

interface Props {
  onClose: () => void;
  onSuccess: (account: CreatedAccount) => void;
}

const ACCOUNT_TYPE_OPTIONS: { value: AccountType; label: string }[] = [
  { value: "bank", label: "Cuenta bancaria" },
  { value: "savings", label: "Cuenta de ahorros" },
  { value: "cash", label: "Efectivo" },
  { value: "digital_wallet", label: "Billetera digital" },
  { value: "credit_card", label: "Tarjeta de crédito" },
  { value: "loan_liability", label: "Préstamo por pagar" },
  { value: "loan_receivable", label: "Préstamo por cobrar" },
];

function getLocalDate(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

export default function AccountForm({ onClose, onSuccess }: Props) {
  const [name, setName] = useState("");
  const [institution, setInstitution] = useState("");
  const [type, setType] = useState<AccountType>("bank");
  const [currency, setCurrency] = useState("COP");
  const [initialBalance, setInitialBalance] = useState("0");
  const [openingDate, setOpeningDate] = useState(getLocalDate());
  const [visibility, setVisibility] = useState<Visibility>("shared");

  const [last4, setLast4] = useState("");
  const [creditLimit, setCreditLimit] = useState("");
  const [cutoffDay, setCutoffDay] = useState("");
  const [paymentDay, setPaymentDay] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const isCreditCard = type === "credit_card";

  const initialBalanceLabel =
    type === "credit_card" || type === "loan_liability"
      ? "Deuda inicial"
      : type === "loan_receivable"
        ? "Saldo inicial por cobrar"
        : "Saldo inicial";

  function handleTypeChange(nextType: AccountType) {
    setType(nextType);
    setError("");

    if (nextType !== "credit_card") {
      setLast4("");
      setCreditLimit("");
      setCutoffDay("");
      setPaymentDay("");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (name.trim().length < 2) {
      setError("El nombre debe tener al menos 2 caracteres.");
      return;
    }

    if (!/^[A-Za-z]{3}$/.test(currency)) {
      setError("Ingresa un código de moneda válido de tres letras.");
      return;
    }

    if (!openingDate) {
      setError("Selecciona la fecha de apertura.");
      return;
    }

    try {
      setSubmitting(true);

      const initialBalanceMinor = toMinorUnits(
        initialBalance.trim() || "0",
        currency.toUpperCase()
      );

      if (initialBalanceMinor < 0) {
        throw new Error("El saldo inicial no puede ser negativo.");
      }

      const details: Record<string, string | number> = {};

      if (isCreditCard) {
        if (last4 && !/^\d{4}$/.test(last4)) {
          throw new Error("Los últimos dígitos deben contener exactamente cuatro números.");
        }

        if (!creditLimit.trim()) {
          throw new Error("Ingresa el cupo de crédito de la tarjeta.");
        }

        const creditLimitMinor = toMinorUnits(
          creditLimit,
          currency.toUpperCase()
        );

        if (creditLimitMinor <= 0) {
          throw new Error("El cupo de crédito debe ser mayor que cero.");
        }

        if (initialBalanceMinor > creditLimitMinor) {
          throw new Error("La deuda inicial no puede superar el cupo de crédito.");
        }

        details.creditLimitMinor = creditLimitMinor;

        if (last4) details.last4 = last4;

        if (cutoffDay.trim()) {
          const value = Number(cutoffDay);
          if (!Number.isInteger(value) || value < 1 || value > 31) {
            throw new Error("El día de corte debe estar entre 1 y 31.");
          }
          details.cutoffDay = value;
        }

        if (paymentDay.trim()) {
          const value = Number(paymentDay);
          if (!Number.isInteger(value) || value < 1 || value > 31) {
            throw new Error("El día de pago debe estar entre 1 y 31.");
          }
          details.paymentDay = value;
        }
      }

      const payload = {
        name: name.trim(),
        institution: institution.trim() || null,
        type,
        currency: currency.toUpperCase(),
        initialBalanceMinor,
        openingDate: new Date(`${openingDate}T12:00:00`).toISOString(),
        visibility,
        ...(isCreditCard ? { details } : {}),
      };

      const response = await fetch("/api/v1/accounts", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const result = await response.json();

      if (!response.ok || !result.success || !result.data) {
        throw new Error(result.message ?? "No se pudo crear la cuenta.");
      }

      onSuccess(result.data as CreatedAccount);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error al crear la cuenta."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      className={styles.form}
      onSubmit={handleSubmit}
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-form-title"
    >
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>GESTIÓN FINANCIERA</span>
          <h2 id="account-form-title">Nueva cuenta</h2>
          <p>Registra una cuenta y configura su saldo inicial.</p>
        </div>

        <button
          className={styles.closeButton}
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Cerrar formulario"
        >
          ×
        </button>
      </header>

      <div className={styles.fields}>
        <div className={styles.field}>
          <label htmlFor="account-type">Tipo de cuenta</label>
          <select
            id="account-type"
            value={type}
            onChange={(event) =>
              handleTypeChange(event.target.value as AccountType)
            }
          >
            {ACCOUNT_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.grid}>
          <div className={styles.field}>
            <label htmlFor="account-name">Nombre</label>
            <input
              id="account-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ej. Cuenta principal"
              minLength={2}
              maxLength={100}
              required
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="account-institution">Institución</label>
            <input
              id="account-institution"
              value={institution}
              onChange={(event) => setInstitution(event.target.value)}
              placeholder="Ej. Bancolombia"
              maxLength={100}
            />
          </div>
        </div>

        <div className={styles.grid}>
          <div className={styles.field}>
            <label htmlFor="account-currency">Moneda</label>
            <input
              id="account-currency"
              value={currency}
              onChange={(event) =>
                setCurrency(event.target.value.toUpperCase().slice(0, 3))
              }
              placeholder="COP"
              minLength={3}
              maxLength={3}
              pattern="[A-Za-z]{3}"
              required
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="account-opening-date">Fecha de apertura</label>
            <input
              id="account-opening-date"
              type="date"
              value={openingDate}
              onChange={(event) => setOpeningDate(event.target.value)}
              required
            />
          </div>
        </div>

        <div className={styles.grid}>
          <div className={styles.field}>
            <label htmlFor="account-initial-balance">
              {initialBalanceLabel} ({currency || "—"})
            </label>
            <input
              id="account-initial-balance"
              type="text"
              inputMode="decimal"
              value={initialBalance}
              onChange={(event) => setInitialBalance(event.target.value)}
              placeholder="0"
              required
            />
            <small>
              {isCreditCard
                ? "Registra la deuda que ya tenías al crear la tarjeta."
                : "Se registrará automáticamente como saldo de apertura."}
            </small>
          </div>

          <div className={styles.field}>
            <label htmlFor="account-visibility">Visibilidad</label>
            <select
              id="account-visibility"
              value={visibility}
              onChange={(event) =>
                setVisibility(event.target.value as Visibility)
              }
            >
              <option value="shared">Compartida en el workspace</option>
              <option value="private">Privada</option>
            </select>
          </div>
        </div>

        {isCreditCard && (
          <section className={styles.section}>
            <div>
              <h3>Información de la tarjeta</h3>
              <p>Configura el cupo y las fechas del ciclo de facturación.</p>
            </div>

            <div className={styles.grid}>
              <div className={styles.field}>
                <label htmlFor="account-credit-limit">
                  Cupo de crédito ({currency || "—"})
                </label>
                <input
                  id="account-credit-limit"
                  type="text"
                  inputMode="decimal"
                  value={creditLimit}
                  onChange={(event) => setCreditLimit(event.target.value)}
                  placeholder="Ej. 5000000"
                  required
                />
              </div>

              <div className={styles.field}>
                <label htmlFor="account-last4">Últimos cuatro dígitos</label>
                <input
                  id="account-last4"
                  inputMode="numeric"
                  value={last4}
                  onChange={(event) =>
                    setLast4(event.target.value.replace(/\D/g, "").slice(0, 4))
                  }
                  placeholder="1234"
                  maxLength={4}
                />
              </div>
            </div>

            <div className={styles.grid}>
              <div className={styles.field}>
                <label htmlFor="account-cutoff-day">Día de corte</label>
                <input
                  id="account-cutoff-day"
                  type="number"
                  min={1}
                  max={31}
                  value={cutoffDay}
                  onChange={(event) => setCutoffDay(event.target.value)}
                  placeholder="Ej. 15"
                />
              </div>

              <div className={styles.field}>
                <label htmlFor="account-payment-day">Día de pago</label>
                <input
                  id="account-payment-day"
                  type="number"
                  min={1}
                  max={31}
                  value={paymentDay}
                  onChange={(event) => setPaymentDay(event.target.value)}
                  placeholder="Ej. 25"
                />
              </div>
            </div>
          </section>
        )}
      </div>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      <footer className={styles.actions}>
        <button
          className={styles.secondaryButton}
          type="button"
          onClick={onClose}
          disabled={submitting}
        >
          Cancelar
        </button>

        <button
          className={styles.primaryButton}
          type="submit"
          disabled={submitting}
        >
          {submitting ? "Guardando..." : "Crear cuenta"}
        </button>
      </footer>
    </form>
  );
}
