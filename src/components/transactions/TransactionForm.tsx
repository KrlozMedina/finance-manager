"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import styles from "./TransactionForm.module.scss";
import { formatCurrency, toMinorUnits } from "@/lib/currency/currency";
import Button from "@/components/ui/Button";
import Select from "@/components/ui/Select/Select";

type TransactionType = "income" | "expense" | "transfer" | "card_purchase" | "card_payment";
type TransactionStatus = "pending" | "confirmed";

export type EditableTransactionType =
  | "income"
  | "expense"
  | "transfer"
  | "card_purchase";

interface PopulatedRef {
  id?: string;
  _id?: string;
  name?: string;
}

export interface EditableTransactionInput {
  id: string;
  type: EditableTransactionType;
  status: "pending";
  description: string;
  amountMinor: number;
  currency: string;
  date: string;
  accountId: string | PopulatedRef | null;
  destinationAccountId?: string | PopulatedRef | null;
  categoryId?: string | PopulatedRef | null;
  splits?: {
    categoryId: string | PopulatedRef;
    amountMinor: number;
  }[];
  notes?: string | null;
  fee?: {
    amountMinor: number;
    currency?: string;
    categoryId: string | PopulatedRef | null;
  } | null;
  exchange?: {
    convertedAmountMinor: number;
  } | null;
}

function refId(value: string | PopulatedRef | null | undefined): string {
  if (!value) return "";
  return typeof value === "string" ? value : value.id ?? value._id ?? "";
}

function minorToInput(amountMinor: number, currency: string): string {
  const digits =
    new Intl.NumberFormat("es-CO", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;

  return (amountMinor / 10 ** digits).toFixed(digits);
}

function formatBogotaDateTime(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );

  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

function dateToInput(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return getBogotaDateTime();
  }

  return formatBogotaDateTime(date);
}

const TRANSFER_ACCOUNT_TYPES = [
  "bank", "savings", "cash", "digital_wallet",
  "loan_liability", "loan_receivable",
] as const;

interface Account {
  id: string;
  name: string;
  type: string;
  currency: string;
  status: string;
}

interface Category {
  id: string;
  name: string;
  type: "income" | "expense";
  children?: Category[];
}

interface CategoryOption {
  id: string;
  label: string;
}

interface Props {
  onClose: () => void;
  onSuccess: () => void;
  initialAccountId?: string;
  initialCreditCardAccountId?: string;
  initialType?: TransactionType;
  initialTransaction?: EditableTransactionInput;
}

function getBogotaDateTime(): string {
  return formatBogotaDateTime(new Date());
}

/** Convierte una hora local de Colombia al instante UTC correspondiente. */
function toBogotaISOString(value: string): string {
  return new Date(`${value}:00-05:00`).toISOString();
}

function flattenCategories(
  categories: Category[],
  level = 0
): CategoryOption[] {
  return categories.flatMap((category) => [
    {
      id: category.id,
      label: `${"— ".repeat(level)}${category.name}`,
    },
    ...flattenCategories(category.children ?? [], level + 1),
  ]);
}

export default function TransactionForm({
  onClose,
  onSuccess,
  initialAccountId,
  initialCreditCardAccountId,
  initialType = "expense",
  initialTransaction,
}: Props) {
  const isEditing = Boolean(initialTransaction);
  const [type, setType] = useState<TransactionType>(initialTransaction?.type ?? initialType);
  const [status, setStatus] = useState<TransactionStatus>(initialTransaction?.status ?? "confirmed");

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [incomeCategories, setIncomeCategories] = useState<CategoryOption[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<CategoryOption[]>([]);

  const [accountId, setAccountId] = useState(initialTransaction ? refId(initialTransaction.accountId) : "");
  const [destinationAccountId, setDestinationAccountId] = useState(initialTransaction ? refId(initialTransaction.destinationAccountId) : "");
  const [creditCardAccountId, setCreditCardAccountId] = useState(initialCreditCardAccountId ?? "");
  const [categoryId, setCategoryId] = useState(initialTransaction ? refId(initialTransaction.categoryId) : "");
  const [useSplits, setUseSplits] = useState(
    Boolean(initialTransaction?.type === "card_purchase" && initialTransaction.splits?.length)
  );
  const [splitRows, setSplitRows] = useState<{ categoryId: string; amount: string }[]>(
    (initialTransaction?.splits ?? []).map((split) => ({
      categoryId: refId(split.categoryId),
      amount: minorToInput(split.amountMinor, initialTransaction?.currency ?? "COP"),
    }))
  );

  const [description, setDescription] = useState(initialTransaction?.description ?? "");
  const [amount, setAmount] = useState(initialTransaction ? minorToInput(initialTransaction.amountMinor, initialTransaction.currency) : "");
  const [destinationAmount, setDestinationAmount] = useState("");
  const [date, setDate] = useState(
    initialTransaction
      ? dateToInput(initialTransaction.date)
      : getBogotaDateTime()
  );
  const [notes, setNotes] = useState(initialTransaction?.notes ?? "");

  const [feeAmount, setFeeAmount] = useState("");
  const [feeCategoryId, setFeeCategoryId] = useState(initialTransaction?.fee ? refId(initialTransaction.fee.categoryId) : "");

  const [loadingData, setLoadingData] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const toISOString = (value: string) => {
    return toBogotaISOString(value);
  };

  useEffect(() => {
    const controller = new AbortController();

    async function loadData() {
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

        const accountsResult = await accountsResponse.json();
        const categoriesResult = await categoriesResponse.json();

        if (!accountsResponse.ok || !accountsResult.success) {
          throw new Error(accountsResult.message ?? "No se pudieron cargar las cuentas.");
        }

        if (!categoriesResponse.ok || !categoriesResult.success) {
          throw new Error(categoriesResult.message ?? "No se pudieron cargar las categorías.");
        }

        const loadedAccounts: Account[] = accountsResult.data ?? [];

        setAccounts(loadedAccounts);
        const initialSourceAccount = loadedAccounts.find(
          (account) =>
            account.id === initialAccountId &&
            account.status === "active" &&
            account.type !== "credit_card"
        );
        const firstSourceAccount = loadedAccounts.find(
          (account) => account.status === "active" && account.type !== "credit_card"
        );
        if (initialTransaction) {
          setAccountId(refId(initialTransaction.accountId));
          setDestinationAccountId(refId(initialTransaction.destinationAccountId));
          const destination = loadedAccounts.find((item) => item.id === refId(initialTransaction.destinationAccountId));
          if (initialTransaction.exchange && destination) {
            setDestinationAmount(minorToInput(initialTransaction.exchange.convertedAmountMinor, destination.currency));
          }
          if (initialTransaction.fee) {
            setFeeAmount(minorToInput(initialTransaction.fee.amountMinor, initialTransaction.currency));
            setFeeCategoryId(refId(initialTransaction.fee.categoryId));
          }
        } else {
          setAccountId(
            initialType === "card_payment"
              ? initialSourceAccount?.id ?? firstSourceAccount?.id ?? ""
              : initialAccountId ?? loadedAccounts[0]?.id ?? ""
          );
        }
        setCreditCardAccountId(initialCreditCardAccountId ?? "");

        const income = flattenCategories(
          categoriesResult.data.income ?? []
        );
        const expense = flattenCategories(
          categoriesResult.data.expense ?? []
        );

        setIncomeCategories(income);
        setExpenseCategories(expense);
        if (!initialTransaction) {
          setCategoryId(expense[0]?.id ?? "");
          setFeeCategoryId(expense[0]?.id ?? "");
        } else {
          setCategoryId(refId(initialTransaction.categoryId));
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;

        setError(
          err instanceof Error ? err.message : "Error al cargar los datos."
        );
      } finally {
        setLoadingData(false);
      }
    }

    loadData();

    return () => controller.abort();
  }, [initialAccountId, initialCreditCardAccountId, initialType, initialTransaction]);

  const selectedCreditCard = accounts.find(
    (account) => account.id === creditCardAccountId && account.type === "credit_card"
  );

  const availableAccounts = useMemo(
    () => accounts.filter((account) =>
      account.status === "active" &&
      (type === "card_purchase"
        ? account.type === "credit_card"
        : type === "transfer"
          ? TRANSFER_ACCOUNT_TYPES.includes(
              account.type as (typeof TRANSFER_ACCOUNT_TYPES)[number]
            )
          : account.type !== "credit_card" &&
            (type !== "card_payment" ||
              !selectedCreditCard || account.currency === selectedCreditCard.currency))
    ),
    [accounts, type, selectedCreditCard]
  );

  const selectedAccount = accounts.find(
    (account) => account.id === accountId
  );

  const selectedDestination = accounts.find(
    (account) => account.id === destinationAccountId
  );

  const categories =
    type === "income" ? incomeCategories : expenseCategories;

  const isDifferentCurrency =
    type === "transfer" &&
    Boolean(selectedAccount && selectedDestination) &&
    selectedAccount?.currency !== selectedDestination?.currency;

  function handleTypeChange(nextType: TransactionType) {
    setType(nextType);
    setError("");
    setAmount("");
    setDestinationAmount("");
    setFeeAmount("");

    if (nextType === "card_purchase") {
      const card = accounts.find((account) => account.id === initialAccountId && account.type === "credit_card" && account.status === "active");
      setAccountId(card?.id ?? accounts.find((account) => account.type === "credit_card" && account.status === "active")?.id ?? "");
      setCategoryId(expenseCategories[0]?.id ?? "");
    } else if (nextType === "card_payment") {
      const card = accounts.find(
        (account) =>
          account.id === creditCardAccountId &&
          account.type === "credit_card" &&
          account.status === "active"
      );
      const source = accounts.find(
        (account) =>
          account.status === "active" &&
          account.type !== "credit_card" &&
          (!card || account.currency === card.currency)
      );
      setAccountId(source?.id ?? "");
    } else if (nextType === "income") {
      setCategoryId(incomeCategories[0]?.id ?? "");
    } else {
      setAccountId((current) => accounts.some((account) => account.id === current && account.type !== "credit_card") ? current : accounts.find((account) => account.status === "active" && account.type !== "credit_card")?.id ?? "");
      setCategoryId(expenseCategories[0]?.id ?? "");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!selectedAccount) {
      setError("Selecciona una cuenta válida.");
      return;
    }

    if (type === "card_purchase" && selectedAccount.type !== "credit_card") {
      setError("Selecciona una tarjeta de crédito activa.");
      return;
    }
    if (type === "card_payment") {
      if (!selectedCreditCard || selectedCreditCard.status !== "active") {
        setError("Selecciona una tarjeta de crédito activa.");
        return;
      }
      if (selectedAccount.type === "credit_card") {
        setError("La cuenta de origen no puede ser una tarjeta de crédito.");
        return;
      }
      if (selectedAccount.currency !== selectedCreditCard.currency) {
        setError("La cuenta de origen y la tarjeta deben tener la misma moneda.");
        return;
      }
    }

    if (description.trim().length < 2) {
      setError("La descripción debe tener al menos 2 caracteres.");
      return;
    }

    if (!date) {
      setError("Selecciona una fecha.");
      return;
    }

    if (
      type === "card_purchase" &&
      (selectedAccount.type !== "credit_card" ||
        selectedAccount.status !== "active")
    ) {
      setError("Selecciona una tarjeta de crédito activa.");
      return;
    }

    try {
      setSubmitting(true);

      const amountMinor = toMinorUnits(amount, selectedAccount.currency);

      if (amountMinor <= 0) {
        throw new Error("El importe debe ser mayor que cero.");
      }

      const common = {
        description: description.trim(),
        date: toISOString(date),
        notes: notes.trim() || null,
        status,
        idempotencyKey: crypto.randomUUID(),
      };

      let payload: Record<string, unknown>;

      if (isEditing && initialTransaction) {
        if (type === "transfer") {
          if (!selectedDestination) {
            throw new Error("Selecciona una cuenta de destino.");
          }
          if (selectedAccount.id === selectedDestination.id) {
            throw new Error("Las cuentas de origen y destino deben ser diferentes.");
          }
          const destinationAmountMinor = isDifferentCurrency
            ? toMinorUnits(destinationAmount, selectedDestination.currency)
            : amountMinor;
          if (destinationAmountMinor <= 0) {
            throw new Error("El importe recibido debe ser mayor que cero.");
          }
          const feeMinor = feeAmount.trim()
            ? toMinorUnits(feeAmount, selectedAccount.currency)
            : 0;
          if (feeAmount.trim() && (!feeCategoryId || feeMinor <= 0)) {
            throw new Error("Verifica el importe y la categoría de la comisión.");
          }
          payload = {
            accountId: selectedAccount.id,
            destinationAccountId: selectedDestination.id,
            description: description.trim(),
            amountMinor,
            destinationAmountMinor,
            currency: selectedAccount.currency,
            date: toISOString(date),
            fee: feeMinor > 0 ? { amountMinor: feeMinor, categoryId: feeCategoryId } : null,
            notes: notes.trim() || null,
          };
        } else if (type === "card_purchase") {
          let normalizedSplits: { categoryId: string; amountMinor: number }[] = [];
          let finalCategoryId: string | null = categoryId || null;

          if (useSplits) {
            if (splitRows.length === 0) {
              throw new Error("Agrega al menos una categoría para dividir la compra.");
            }

            normalizedSplits = splitRows.map((row) => {
              if (!row.categoryId || !row.amount.trim()) {
                throw new Error("Completa la categoría y el importe de cada división.");
              }

              const splitAmountMinor = toMinorUnits(row.amount, selectedAccount.currency);
              if (splitAmountMinor <= 0) {
                throw new Error("Cada división debe tener un importe mayor que cero.");
              }

              return {
                categoryId: row.categoryId,
                amountMinor: splitAmountMinor,
              };
            });

            const categoryIds = normalizedSplits.map((split) => split.categoryId);
            if (new Set(categoryIds).size !== categoryIds.length) {
              throw new Error("No puedes repetir categorías en las divisiones.");
            }

            const splitsTotal = normalizedSplits.reduce(
              (total, split) => total + split.amountMinor,
              0
            );
            if (splitsTotal !== amountMinor) {
              throw new Error("La suma de las divisiones debe coincidir con el importe total de la compra.");
            }

            finalCategoryId = null;
          } else if (!finalCategoryId) {
            throw new Error("Selecciona una categoría.");
          }

          payload = {
            accountId: selectedAccount.id,
            description: description.trim(),
            amountMinor,
            date: toISOString(date),
            categoryId: finalCategoryId,
            splits: normalizedSplits,
            notes: notes.trim() || null,
          };
        } else {
          if (!categoryId) {
            throw new Error("Selecciona una categoría.");
          }

          payload = {
            accountId: selectedAccount.id,
            description: description.trim(),
            amountMinor,
            date: toISOString(date),
            categoryId,
            notes: notes.trim() || null,
            currency: selectedAccount.currency,
          };
        }

        const response = await fetch(`/api/v1/transactions/${initialTransaction.id}`, {
          method: "PATCH",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const result = await response.json();
        if (!response.ok || !result.success) {
          throw new Error(result.message ?? "No se pudo actualizar el movimiento.");
        }
        onSuccess();
        onClose();
        return;
      }

      if (type === "card_payment") {
        payload = {
          ...common,
          type: "card_payment",
          paymentAccountId: selectedAccount.id,
          creditCardAccountId: selectedCreditCard!.id,
          amountMinor,
        };
      } else if (type === "transfer") {
        if (!selectedDestination) {
          throw new Error("Selecciona una cuenta de destino.");
        }

        if (selectedAccount.id === selectedDestination.id) {
          throw new Error("Las cuentas de origen y destino deben ser diferentes.");
        }

        if (
          !TRANSFER_ACCOUNT_TYPES.includes(
            selectedAccount.type as (typeof TRANSFER_ACCOUNT_TYPES)[number]
          ) ||
          !TRANSFER_ACCOUNT_TYPES.includes(
            selectedDestination.type as (typeof TRANSFER_ACCOUNT_TYPES)[number]
          )
        ) {
          throw new Error("Selecciona cuentas compatibles con transferencias.");
        }

        const destinationAmountMinor =
          isDifferentCurrency
            ? toMinorUnits(destinationAmount, selectedDestination.currency)
            : amountMinor;

        if (destinationAmountMinor <= 0) {
          throw new Error("El importe recibido debe ser mayor que cero.");
        }

        if (feeAmount.trim() && !feeCategoryId) {
          throw new Error("Selecciona una categoría para la comisión.");
        }

        const feeMinor = feeAmount.trim()
          ? toMinorUnits(feeAmount, selectedAccount.currency)
          : 0;

        if (feeAmount.trim() && feeMinor <= 0) {
          throw new Error("La comisión debe ser mayor que cero.");
        }

        payload = {
          ...common,
          type: "transfer",
          sourceAccountId: selectedAccount.id,
          destinationAccountId: selectedDestination.id,
          amountMinor,
          destinationAmountMinor,
          ...(feeMinor > 0
            ? {
                fee: {
                  amountMinor: feeMinor,
                  categoryId: feeCategoryId,
                },
              }
            : {}),
        };
      } else {
        if (!categoryId) {
          throw new Error("Selecciona una categoría.");
        }

        payload = {
          ...common,
          type,
          accountId: selectedAccount.id,
          amountMinor,
          currency: selectedAccount.currency,
          categoryId,
        };
      }

      const response = await fetch("/api/v1/transactions", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message ?? "No se pudo registrar el movimiento.");
      }

      onSuccess();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Error al registrar el movimiento."
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loadingData) {
    return (
      <div className={styles.form}>
        <p>Cargando información...</p>
      </div>
    );
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <header className={styles.header}>
        <div>
          <h2>{isEditing ? "Editar movimiento" : "Nuevo movimiento"}</h2>
          <p>{isEditing ? "Actualiza los datos del movimiento pendiente." : "Registra un ingreso, gasto, transferencia, compra o pago de tarjeta."}</p>
        </div>

        <Button type="button" onClick={onClose} aria-label="Cerrar">
          ×
        </Button>
      </header>

      {!isEditing && <div className={styles.typeSelector}>
        {(["income", "expense", "transfer", "card_purchase", "card_payment"] as const).map((item) => (
          <Button
            key={item}
            type="button"
            className={type === item ? styles.active : ""}
            onClick={() => handleTypeChange(item)}
          >
            {item === "income"
              ? "Ingreso"
              : item === "expense"
                ? "Gasto"
                : item === "transfer"
                  ? "Transferencia"
                  : item === "card_purchase"
                    ? "Compra con tarjeta"
                    : "Pago de tarjeta"}
          </Button>
        ))}
      </div>}

      <div className={styles.field}>
        <label htmlFor="transaction-description">Descripción</label>
        <input
          id="transaction-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Ej. Compra de mercado"
          minLength={2}
          maxLength={120}
          required
        />
      </div>

      <div className={styles.grid}>
        <div className={styles.field}>
          <label htmlFor="transaction-date">Fecha y hora</label>
            <input
              id="transaction-date"
              type="datetime-local"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              required
            />
        </div>

        {!isEditing && <div className={styles.field}>
          {!isEditing && (
            <Select
              id="transaction-status"
              label="Estado"
              value={status}
              onChange={(value) => setStatus(value as TransactionStatus)}
              options={[
                { value: "confirmed", label: "Confirmado" },
                { value: "pending", label: "Pendiente" },
              ]}
            />
          )}
        </div>}
      </div>

      <div className={styles.field}>
        <Select
          id="transaction-account"
          label={
            type === "transfer" || type === "card_payment"
              ? "Cuenta de origen"
              : type === "card_purchase"
                ? "Tarjeta de crédito"
                : "Cuenta"
          }
          value={accountId}
          onChange={setAccountId}
          placeholder="Seleccionar cuenta"
          options={availableAccounts.map((account) => ({
            value: account.id,
            label: `${account.name} (${account.currency})`,
          }))}
        />
      </div>

      {type === "card_payment" && (
        <div className={styles.field}>
          <Select
            id="payment-credit-card"
            label="Tarjeta de crédito destino"
            value={creditCardAccountId}
            onChange={(nextCardId) => {
              setCreditCardAccountId(nextCardId);

              const nextCard = accounts.find(
                (account) => account.id === nextCardId
              );

              const compatibleSource = accounts.find(
                (account) =>
                  account.status === "active" &&
                  account.type !== "credit_card" &&
                  account.currency === nextCard?.currency
              );

              setAccountId((current) => {
                const currentAccount = accounts.find(
                  (account) => account.id === current
                );

                return currentAccount?.currency === nextCard?.currency
                  ? current
                  : compatibleSource?.id ?? "";
              });
            }}
            placeholder="Seleccionar tarjeta"
            options={accounts
              .filter(
                (account) =>
                  account.type === "credit_card" &&
                  account.status === "active"
              )
              .map((account) => ({
                value: account.id,
                label: `${account.name} (${account.currency})`,
              }))}
          />
        </div>
      )}

      {type === "transfer" ? (
        <>
          <div className={styles.field}>
            <Select
              id="destination-account"
              label="Cuenta de destino"
              value={destinationAccountId}
              onChange={setDestinationAccountId}
              placeholder="Seleccionar cuenta"
              options={availableAccounts
                .filter((account) => account.id !== accountId)
                .map((account) => ({
                  value: account.id,
                  label: `${account.name} (${account.currency})`,
                }))}
            />
          </div>

          <div className={styles.grid}>
            <div className={styles.field}>
              <label htmlFor="transfer-amount">
                Importe enviado ({selectedAccount?.currency ?? "—"})
              </label>
              <input
                id="transfer-amount"
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="0.00"
                required
              />
            </div>

            {isDifferentCurrency && (
              <div className={styles.field}>
                <label htmlFor="destination-amount">
                  Importe recibido ({selectedDestination?.currency})
                </label>
                <input
                  id="destination-amount"
                  type="text"
                  inputMode="decimal"
                  value={destinationAmount}
                  onChange={(event) => setDestinationAmount(event.target.value)}
                  placeholder="0.00"
                  required
                />
              </div>
            )}
          </div>

          {isDifferentCurrency && amount && destinationAmount && (
            <p className={styles.helper}>
              Tipo de cambio efectivo:{" "}
              {Number(destinationAmount) / Number(amount)}
            </p>
          )}

          <div className={styles.section}>
            <h3>Comisión (opcional)</h3>

            <div className={styles.grid}>
              <div className={styles.field}>
                <label htmlFor="transfer-fee">
                  Importe ({selectedAccount?.currency ?? "—"})
                </label>
                <input
                  id="transfer-fee"
                  type="text"
                  inputMode="decimal"
                  value={feeAmount}
                  onChange={(event) => setFeeAmount(event.target.value)}
                  placeholder="0.00"
                />
              </div>

              <div className={styles.field}>
                <Select
                  id="fee-category"
                  label="Categoría de comisión"
                  value={feeCategoryId}
                  onChange={setFeeCategoryId}
                  disabled={!feeAmount.trim()}
                  placeholder="Seleccionar"
                  options={expenseCategories.map((category) => ({
                    value: category.id,
                    label: category.label,
                  }))}
                />
              </div>
            </div>
          </div>
        </>
      ) : type === "card_payment" ? (
        <div className={styles.field}>
          <label htmlFor="transaction-amount">
            Importe ({selectedAccount?.currency ?? "—"})
          </label>
          <input
            id="transaction-amount"
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0.00"
            required
          />
        </div>
      ) : (
        <>
          <div className={styles.grid}>
            <div className={styles.field}>
              <label htmlFor="transaction-amount">
                Importe ({selectedAccount?.currency ?? "—"})
              </label>
              <input
                id="transaction-amount"
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="0.00"
                required
              />
            </div>

            {isEditing && type === "card_purchase" ? (
              <div className={styles.field}>
                <label>Distribución por categorías</label>
                <div className={styles.actions}>
                  <Button
                    type="button"
                    aria-pressed={!useSplits}
                    onClick={() => {
                      if (useSplits && splitRows[0]?.categoryId) {
                        setCategoryId(splitRows[0].categoryId);
                      }
                      setUseSplits(false);
                    }}
                  >
                    Una categoría
                  </Button>

                  <Button
                    type="button"
                    aria-pressed={useSplits}
                    onClick={() => {
                      if (splitRows.length === 0) {
                        setSplitRows([{ categoryId: categoryId || expenseCategories[0]?.id || "", amount }]);
                      }
                      setUseSplits(true);
                    }}
                  >
                    Dividir por categorías
                  </Button>
                </div>

                {!useSplits ? (
                  <Select
                    id="transaction-category"
                    label="Categoría"
                    value={categoryId}
                    onChange={setCategoryId}
                    placeholder="Seleccionar categoría"
                    options={expenseCategories.map((category) => ({
                      value: category.id,
                      label: category.label,
                    }))}
                  />
                ) : (
                  <div className={styles.field}>
                    {splitRows.map((row, index) => (
                      <div className={styles.grid} key={`split-${index}`}>
                        <Select
                          ariaLabel={`Categoría de división ${index + 1}`}
                          value={row.categoryId}
                          onChange={(value) =>
                            setSplitRows((current) =>
                              current.map((item, itemIndex) =>
                                itemIndex === index
                                  ? { ...item, categoryId: value }
                                  : item
                              )
                            )
                          }
                          placeholder="Seleccionar categoría"
                          options={expenseCategories.map((category) => ({
                            value: category.id,
                            label: category.label,
                          }))}
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Importe de división ${index + 1}`}
                          placeholder="0.00"
                          value={row.amount}
                          onChange={(event) => setSplitRows((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, amount: event.target.value } : item))}
                          required
                        />
                        <Button
                          type="button"
                          onClick={() => setSplitRows((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                          disabled={splitRows.length === 1}
                          aria-label={`Eliminar división ${index + 1}`}
                        >
                          Quitar
                        </Button>
                      </div>
                    ))}
                    <Button
                      type="button"
                      onClick={() => setSplitRows((current) => [...current, { categoryId: "", amount: "" }])}
                    >
                      Añadir categoría
                    </Button>
                    <p>
                      La suma de las divisiones debe ser igual al importe total de la compra.
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className={styles.field}>
                <Select
                  id="transaction-category"
                  label="Categoría"
                  value={categoryId}
                  onChange={setCategoryId}
                  placeholder="Seleccionar categoría"
                  options={categories.map((category) => ({
                    value: category.id,
                    label: category.label,
                  }))}
                />
              </div>
            )}
          </div>
        </>
      )}

      <div className={styles.field}>
        <label htmlFor="transaction-notes">Notas (opcional)</label>
        <textarea
          id="transaction-notes"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={3}
          maxLength={1000}
          placeholder="Información adicional..."
        />
      </div>

      {selectedAccount && amount && (
        <div className={styles.preview}>
          <span>Importe</span>
          <strong>
            {(() => {
              try {
                return formatCurrency(
                  toMinorUnits(amount, selectedAccount.currency),
                  selectedAccount.currency
                );
              } catch {
                return "Importe pendiente de validar";
              }
            })()}
          </strong>
        </div>
      )}

      {error && <p className={styles.error}>{error}</p>}

      <footer className={styles.actions}>
        <Button type="button" onClick={onClose} disabled={submitting}>
          Cancelar
        </Button>

        <Button
          type="submit"
          disabled={submitting || availableAccounts.length === 0}
        >
          {submitting ? "Guardando..." : isEditing ? "Guardar cambios" : type === "card_payment" ? "Registrar pago" : "Registrar movimiento"}
        </Button>
      </footer>
    </form>
  );
}
