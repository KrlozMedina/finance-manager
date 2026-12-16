
"use client";

import { useMemo, useState, type FormEvent } from "react";

import Button from "@/components/ui/Button";
import Select from "@/components/ui/Select/Select";

import type { BudgetExecution } from "@/modules/budgets/budget.types";
import type { Category } from "@/modules/categories/category.types";

import {
  CURRENCIES,
  getCurrencyExponent,
  toMinorUnits,
} from "@/lib/currency/currency";

import styles from "./BudgetForm.module.scss";

interface Props {
  categories: Category[];
  period: string;
  defaultCurrency: string;
  budget?: BudgetExecution;
  initialValues?: {
    categoryType: "income" | "expense";
    categoryId: string;
    amountMinor: number;
    currency: string;
  };
  onClose: () => void;
  onSuccess: () => void;
}

function getCategoryOptions(categories: Category[]) {
  return categories
    .filter((category) => category.status === "active")
    .flatMap((category) => [
      {
        value: category.id,
        label: category.name,
      },
      ...category.children
        .filter((child) => child.status === "active")
        .map((child) => ({
          value: child.id,
          label: `${category.name} / ${child.name}`,
        })),
    ]);
}

export default function BudgetForm({
  categories,
  period,
  defaultCurrency,
  budget,
  initialValues,
  onClose,
  onSuccess,
}: Props) {
  const isEditing = Boolean(budget);
  const isDuplicating = Boolean(initialValues);

  const initialCurrency =
    budget?.currency ??
    initialValues?.currency ??
    (
      CURRENCIES.some((item) => item.code === defaultCurrency)
        ? defaultCurrency
        : "COP"
    );

  const [categoryType, setCategoryType] = useState<"income" | "expense">(
    budget?.categoryType ?? initialValues?.categoryType ?? "expense"
  );

  const [categoryId, setCategoryId] = useState(
    budget?.categoryId ?? initialValues?.categoryId ?? ""
  );

  const [selectedPeriod, setSelectedPeriod] = useState(period);

  const [amount, setAmount] = useState(() => {
    const initialAmount =
      budget?.amountMinor ?? initialValues?.amountMinor;

    if (initialAmount === undefined) return "";

    const exponent = getCurrencyExponent(initialCurrency);

    return (initialAmount / 10 ** exponent).toString();
  });

  const [currency, setCurrency] = useState(initialCurrency);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const categoryOptions = useMemo(
    () => [
      {
        value: "",
        label:
          categoryType === "income"
            ? "Selecciona una fuente de ingreso"
            : "Selecciona una categoría de gasto",
      },
      ...getCategoryOptions(
        categories.filter((category) => category.type === categoryType)
      ),
    ],
    [categories, categoryType]
  );

  const currencyOptions = useMemo(
    () =>
      CURRENCIES.map((item) => ({
        value: item.code,
        label: `${item.code} - ${item.name}`,
      })),
    []
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!isEditing && !categoryId) {
      setError(
        categoryType === "income"
          ? "Selecciona una fuente de ingreso."
          : "Selecciona una categoría de gasto."
      );
      return;
    }

    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(selectedPeriod)) {
      setError("Selecciona un periodo válido.");
      return;
    }

    let amountMinor: number;

    try {
      amountMinor = toMinorUnits(amount, currency);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "El importe no es válido."
      );
      return;
    }

    if (amountMinor <= 0) {
      setError("El importe debe ser mayor que cero.");
      return;
    }

    try {
      setSubmitting(true);

      // Consulta el periodo seleccionado, incluyendo archivados, para evitar
      // validar contra una lista desactualizada del periodo principal.
      if (!isEditing) {
        const existingResponse = await fetch(
          `/api/v1/budgets?period=${encodeURIComponent(selectedPeriod)}&includeArchived=true`,
          {
            method: "GET",
            credentials: "include",
            cache: "no-store",
          }
        );
        const existingResult = await existingResponse.json();

        if (
          !existingResponse.ok ||
          !existingResult.success ||
          !Array.isArray(existingResult.data)
        ) {
          throw new Error(
            existingResult.message ||
              "No fue posible validar los presupuestos del periodo seleccionado."
          );
        }

        const duplicate = existingResult.data.some(
          (item: BudgetExecution) =>
            item.categoryId === categoryId && item.currency === currency
        );

        if (duplicate) {
          throw new Error(
            "Ya existe un presupuesto para esta categoría, periodo y moneda. Los presupuestos archivados también cuentan."
          );
        }
      }

      const response = await fetch(
        isEditing
          ? `/api/v1/budgets/${budget!.budgetId}`
          : "/api/v1/budgets",
        {
          method: isEditing ? "PATCH" : "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(
            isEditing
              ? { amountMinor }
              : {
                  categoryId,
                  period: selectedPeriod,
                  amountMinor,
                  currency,
                }
          ),
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success || !result.data) {
        throw new Error(
          result.message ||
            `No se pudo ${
              isEditing ? "actualizar" : "crear"
            } el presupuesto.`
        );
      }

      onSuccess();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error inesperado."
      );
    } finally {
      setSubmitting(false);
    }
  }

  const exponent = getCurrencyExponent(currency);

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <div className={styles.fields}>
        {!isEditing && (
          <>
            <div className={styles.field}>
              <Select
                id="budget-category-type"
                label="Tipo de presupuesto"
                value={categoryType}
                onChange={(value) => {
                  if (value !== "income" && value !== "expense") return;

                  setCategoryType(value);
                  setCategoryId("");
                  setError("");
                }}
                options={[
                  { value: "expense", label: "Gastos" },
                  { value: "income", label: "Ingresos" },
                ]}
                disabled={submitting || isDuplicating}
              />
            </div>

            <div className={styles.field}>
              <Select
                id="budget-category"
                label={
                  categoryType === "income"
                    ? "Fuente de ingreso"
                    : "Categoría de gasto"
                }
                value={categoryId}
                onChange={setCategoryId}
                options={categoryOptions}
                disabled={submitting || isDuplicating}
              />

              <small>
                Puedes seleccionar una categoría principal o una subcategoría.
              </small>
            </div>
          </>
        )}

        <div className={styles.field}>
          <label htmlFor="budget-period">Periodo</label>
          <input
            id="budget-period"
            type="month"
            value={selectedPeriod}
            onChange={(event) => {
              setSelectedPeriod(event.target.value);
              setError("");
            }}
            disabled={submitting || (!isDuplicating && !isEditing)}
          />
        </div>

        <div className={styles.field}>
          <Select
            id="budget-currency"
            label="Moneda"
            value={currency}
            onChange={(value) => {
              setCurrency(value);
              setAmount("");
              setError("");
            }}
            options={currencyOptions}
            disabled={submitting || isEditing || isDuplicating}
          />

          {isEditing && (
            <small>
              La moneda no se puede modificar después de crear el presupuesto.
            </small>
          )}
        </div>

        <div className={styles.field}>
          <label htmlFor="budget-amount">
            Importe del presupuesto
          </label>

          <input
            id="budget-amount"
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder={
              exponent === 0 ? "Ej. 500000" : "Ej. 500000.00"
            }
            autoComplete="off"
            required
            disabled={submitting}
          />

          <small>
            {exponent === 0
              ? "Esta moneda no admite decimales."
              : `Esta moneda admite hasta ${exponent} decimales.`}
          </small>
        </div>
      </div>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      <footer className={styles.actions}>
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
        >
          {submitting
            ? "Guardando..."
            : isEditing
              ? "Guardar cambios"
              : isDuplicating
                ? "Duplicar presupuesto"
                : "Crear presupuesto"}
        </Button>
      </footer>
    </form>
  );
}
