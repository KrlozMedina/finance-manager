"use client";

import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { toMinorUnits, fromMinorUnits } from "@/lib/currency/currency";
import type { AccountCardData } from "./AccountCard";
import styles from "./AccountEditForm.module.scss";
import Button from "@/components/ui/Button";

interface Props {
  account: AccountCardData;
  onClose: () => void;
  onSuccess: () => void;
}

export default function AccountEditForm({ account, onClose, onSuccess }: Props) {
  const [name, setName] = useState(account.name);
  const [institution, setInstitution] = useState(account.institution ?? "");
  const [visibility, setVisibility] = useState(account.visibility);
  const [last4, setLast4] = useState(account.details?.last4 ?? "");
  const [creditLimit, setCreditLimit] = useState(
    typeof account.details?.creditLimitMinor === "number"
      ? String(fromMinorUnits(account.details.creditLimitMinor, account.currency))
      : ""
  );
  const [cutoffDay, setCutoffDay] = useState(account.details?.cutoffDay?.toString() ?? "");
  const [paymentDay, setPaymentDay] = useState(account.details?.paymentDay?.toString() ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const submittingRef = useRef(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submittingRef.current) return;

    submittingRef.current = true;
    setSubmitting(true);
    setError("");

    try {
      if (name.trim().length < 2 || name.trim().length > 100) {
        throw new Error("El nombre debe tener entre 2 y 100 caracteres.");
      }

      const payload: Record<string, unknown> = {
        name: name.trim(),
        institution: institution.trim() || null,
        visibility,
      };

      if (account.type === "credit_card") {
        if (last4 && !/^\d{4}$/.test(last4)) {
          throw new Error("Los últimos dígitos deben contener cuatro números.");
        }

        if (!creditLimit.trim()) {
          throw new Error("Ingresa el cupo de crédito.");
        }

        const creditLimitMinor = toMinorUnits(
          creditLimit,
          account.currency
        );

        if (creditLimitMinor <= 0) {
          throw new Error("El cupo debe ser mayor que cero.");
        }

        const details: Record<string, string | number | null> = {
          last4: last4 || null,
          creditLimitMinor,
          cutoffDay: cutoffDay.trim() ? Number(cutoffDay) : null,
          paymentDay: paymentDay.trim() ? Number(paymentDay) : null,
        };

        for (const field of ["cutoffDay", "paymentDay"] as const) {
          const value = details[field];

          if (
            value !== null &&
            (typeof value !== "number" ||
              !Number.isInteger(value) ||
              value < 1 ||
              value > 31)
          ) {
            throw new Error(
              `${field === "cutoffDay" ? "El día de corte" : "El día de pago"} debe estar entre 1 y 31.`
            );
          }
        }

        payload.details = details;
      }

      const response = await fetch(`/api/v1/accounts/${account.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || "No se pudo actualizar la cuenta.");
      }

      onSuccess();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error inesperado."
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <p className={styles.description}>
        Actualiza los datos de identificación. El tipo, la moneda y el historial contable no se modifican.
      </p>

      <div className={styles.field}>
        <label htmlFor="edit-account-name">Nombre</label>
        <input
          id="edit-account-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          minLength={2}
          maxLength={100}
          required
          disabled={submitting}
        />
      </div>

      <div className={styles.field}>
        <label htmlFor="edit-account-institution">Institución</label>
        <input
          id="edit-account-institution"
          value={institution}
          onChange={(event) => setInstitution(event.target.value)}
          maxLength={100}
          placeholder="Opcional"
          disabled={submitting}
        />
      </div>

      <div className={styles.field}>
        <label htmlFor="edit-account-visibility">Visibilidad</label>
        <select
          id="edit-account-visibility"
          value={visibility}
          onChange={(event) => setVisibility(event.target.value as "private" | "shared")}
          disabled={submitting}
        >
          <option value="shared">Compartida</option>
          <option value="private">Privada</option>
        </select>
      </div>

      {account.type === "credit_card" && (
        <fieldset className={styles.details}>
          <legend>Detalles de la tarjeta</legend>
          <div className={styles.field}>
            <label htmlFor="edit-account-last4">Últimos cuatro dígitos</label>
            <input
              id="edit-account-last4"
              inputMode="numeric"
              maxLength={4}
              value={last4}
              onChange={(event) => setLast4(event.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="Opcional"
              disabled={submitting}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="edit-account-credit-limit">Cupo total ({account.currency})</label>
            <input
              id="edit-account-credit-limit"
              inputMode="decimal"
              value={creditLimit}
              onChange={(event) => setCreditLimit(event.target.value)}
              required
              disabled={submitting}
            />
          </div>
          <div className={styles.twoColumns}>
            <div className={styles.field}>
              <label htmlFor="edit-account-cutoff">Día de corte</label>
              <input
                id="edit-account-cutoff"
                type="number"
                min={1}
                max={31}
                value={cutoffDay}
                onChange={(event) => setCutoffDay(event.target.value)}
                disabled={submitting}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="edit-account-payment">Día de pago</label>
              <input
                id="edit-account-payment"
                type="number"
                min={1}
                max={31}
                value={paymentDay}
                onChange={(event) => setPaymentDay(event.target.value)}
                disabled={submitting}
              />
            </div>
          </div>
        </fieldset>
      )}

      {error && <p className={styles.error} role="alert">{error}</p>}

      <div className={styles.actions}>
        <Button
          type="button"
          variant="secondary"
          onClick={onClose}
          disabled={submitting}
        >
          Cancelar
        </Button>

        <Button
          type="submit"
          variant="primary"
          disabled={submitting}
          loading={submitting}
        >
          Guardar cambios
        </Button>
      </div>
    </form>
  );
}
