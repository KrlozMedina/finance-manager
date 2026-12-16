"use client";

import { FormEvent, useMemo, useState } from "react";
import styles from "./TransactionForm.module.scss";
import { formatCurrency, toMinorUnits } from "@/lib/currency/currency";
import Button from "@/components/ui/Button";

type CategoryRef = string | { id?: string; _id?: string; name?: string };

interface RefundSplit {
  categoryId: CategoryRef;
  amountMinor: number;
}

export interface RefundablePurchase {
  id: string;
  description: string;
  amountMinor: number;
  currency: string;
  status: string;
  categoryId?: CategoryRef | null;
  splits?: RefundSplit[];
}

interface Props {
  transaction: RefundablePurchase;
  onClose: () => void;
  onSuccess: () => void;
}

function getCategoryId(value: CategoryRef): string {
  return typeof value === "string" ? value : value.id ?? value._id ?? "";
}

function getCategoryName(value: CategoryRef, index: number): string {
  return typeof value === "string"
    ? `Categoría ${index + 1}`
    : value.name ?? `Categoría ${index + 1}`;
}

export default function CardRefundForm({
  transaction,
  onClose,
  onSuccess,
}: Props) {
  const originalSplits = useMemo(
    () => (transaction.splits ?? []).filter((split) => getCategoryId(split.categoryId)),
    [transaction.splits]
  );
  const isSplitPurchase = originalSplits.length > 0;
  const singleCategoryId = transaction.categoryId
    ? getCategoryId(transaction.categoryId)
    : "";

  const [description, setDescription] = useState(
    `Reembolso de: ${transaction.description}`
  );
  const [amount, setAmount] = useState("");
  const [splitAmounts, setSplitAmounts] = useState<string[]>(
    originalSplits.map(() => "")
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const totalMinor = useMemo(() => {
    try {
      return isSplitPurchase
        ? splitAmounts.reduce(
            (sum, value) => sum + (value.trim() ? toMinorUnits(value, transaction.currency) : 0),
            0
          )
        : amount.trim()
          ? toMinorUnits(amount, transaction.currency)
          : 0;
    } catch {
      return 0;
    }
  }, [amount, splitAmounts, isSplitPurchase, transaction.currency]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (description.trim().length < 2) {
      setError("La descripción debe tener al menos 2 caracteres.");
      return;
    }

    try {
      const splits = isSplitPurchase
        ? originalSplits
            .map((split, index) => ({
              categoryId: getCategoryId(split.categoryId),
              amountMinor: splitAmounts[index]?.trim()
                ? toMinorUnits(splitAmounts[index], transaction.currency)
                : 0,
            }))
            .filter((split) => split.amountMinor > 0)
        : undefined;

      const amountMinor = isSplitPurchase
        ? splits!.reduce((sum, split) => sum + split.amountMinor, 0)
        : toMinorUnits(amount, transaction.currency);

      if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
        throw new Error("Ingresa un importe de reembolso válido.");
      }
      if (amountMinor > transaction.amountMinor) {
        throw new Error("El reembolso no puede superar el importe de la compra original.");
      }
      if (isSplitPurchase && splits!.some((split) => {
        const original = originalSplits.find(
          (item) => getCategoryId(item.categoryId) === split.categoryId
        );
        return !original || split.amountMinor > original.amountMinor;
      })) {
        throw new Error("El importe de una categoría no puede superar lo comprado en esa categoría.");
      }
      if (!isSplitPurchase && !singleCategoryId) {
        throw new Error("La compra no tiene una categoría asociada. No es posible solicitar el reembolso desde aquí.");
      }

      setSaving(true);
      const response = await fetch(
        `/api/v1/transactions/${transaction.id}/refunds`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            description: description.trim(),
            amountMinor,
            ...(isSplitPurchase
              ? { splits }
              : { categoryId: singleCategoryId }),
            idempotencyKey: crypto.randomUUID(),
          }),
        }
      );

      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.message || "No fue posible solicitar el reembolso.");
      }

      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al solicitar el reembolso.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <header className={styles.header}>
        <div>
          <h2>Solicitar reembolso</h2>
          <p>{transaction.description}</p>
        </div>
        <Button type="button" onClick={onClose} aria-label="Cerrar">×</Button>
      </header>

      <section className={styles.section}>
        <p>
          Compra original: <strong>{formatCurrency(transaction.amountMinor, transaction.currency)}</strong>
        </p>
        <p className={styles.helper}>
          El reembolso se registrará como pendiente. Su confirmación actualizará el saldo de la tarjeta.
        </p>
      </section>

      <div className={styles.field}>
        <label htmlFor="refund-description">Descripción</label>
        <input
          id="refund-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          maxLength={160}
          required
        />
      </div>

      {isSplitPurchase ? (
        <section className={styles.section}>
          <h3>Distribución por categoría</h3>
          {originalSplits.map((split, index) => (
            <div className={styles.field} key={`${getCategoryId(split.categoryId)}-${index}`}>
              <label htmlFor={`refund-split-${index}`}>
                {getCategoryName(split.categoryId, index)} · Compra:{" "}
                {formatCurrency(split.amountMinor, transaction.currency)}
              </label>
              <input
                id={`refund-split-${index}`}
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={splitAmounts[index] ?? ""}
                onChange={(event) =>
                  setSplitAmounts((current) =>
                    current.map((value, itemIndex) =>
                      itemIndex === index ? event.target.value : value
                    )
                  )
                }
                placeholder="0.00"
              />
            </div>
          ))}
        </section>
      ) : (
        <div className={styles.field}>
          <label htmlFor="refund-amount">Importe del reembolso ({transaction.currency})</label>
          <input
            id="refund-amount"
            type="number"
            min="0.01"
            step="0.01"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            required
          />
        </div>
      )}

      <div className={styles.preview}>
        <span>Total del reembolso</span>
        <strong>{formatCurrency(totalMinor, transaction.currency)}</strong>
      </div>

      {error && <p className={styles.error}>{error}</p>}

      <footer className={styles.actions}>
        <Button type="button" onClick={onClose} disabled={saving}>Cancelar</Button>
        <Button type="submit" disabled={saving}>
          {saving ? "Enviando..." : "Solicitar reembolso"}
        </Button>
      </footer>
    </form>
  );
}
