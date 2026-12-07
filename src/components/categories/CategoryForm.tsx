
"use client";

import { useMemo, useState } from "react";
import type { FormEvent } from "react";

import Button from "@/components/ui/Button";
import Select from "@/components/ui/Select/Select";
import { CATEGORY_ICONS } from "@/modules/categories/category-icons";

import type {
  Category,
  CategoryType,
} from "@/modules/categories/category.types";

import styles from "./CategoryForm.module.scss";

interface Props {
  categories: Category[];
  category?: Category;
  onClose: () => void;
  onSuccess: () => void;
}

const TYPE_OPTIONS = [
  { value: "expense", label: "Gasto" },
  { value: "income", label: "Ingreso" },
];

export default function CategoryForm({
  categories,
  category,
  onClose,
  onSuccess,
}: Props) {
  const isEditing = Boolean(category);

  const [name, setName] = useState(category?.name ?? "");
  const [type, setType] = useState<CategoryType>(
    category?.type ?? "expense"
  );
  const [parentId, setParentId] = useState(category?.parentId ?? "");
  const [icon, setIcon] = useState(
    category?.icon ?? "circle-dollar-sign"
  );
  const [color, setColor] = useState(category?.color ?? "#64748b");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const parentOptions = useMemo(() => {
    const roots = categories.filter(
      (item) =>
        item.type === type && item.status === "active"
    );

    return [
      { value: "", label: "Sin categoría principal" },
      ...roots.map((item) => ({
        value: item.id,
        label: item.name,
      })),
    ];
  }, [categories, type]);

  function handleTypeChange(value: string) {
    setType(value as CategoryType);
    setParentId("");
    setError("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    const normalizedName = name.trim();

    if (normalizedName.length < 2 || normalizedName.length > 60) {
      setError("El nombre debe tener entre 2 y 60 caracteres.");
      return;
    }

    if (!/^#[0-9A-Fa-f]{6}$/.test(color)) {
      setError("Selecciona un color hexadecimal válido.");
      return;
    }

    try {
      setSubmitting(true);

      const response = await fetch(
        isEditing
          ? `/api/v1/categories/${category!.id}`
          : "/api/v1/categories",
        {
          method: isEditing ? "PATCH" : "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(
            isEditing
              ? {
                  name: normalizedName,
                  icon,
                  color,
                }
              : {
                  name: normalizedName,
                  type,
                  parentId: parentId || null,
                  icon,
                  color,
                }
          ),
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success || !result.data) {
        throw new Error(
          result.message ||
            `No se pudo ${isEditing ? "actualizar" : "crear"} la categoría.`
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

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <div className={styles.fields}>
        {!isEditing && (
          <>
            <div className={styles.field}>
              <Select
                id="category-type"
                label="Tipo de categoría"
                value={type}
                onChange={handleTypeChange}
                options={TYPE_OPTIONS}
                disabled={submitting}
              />
            </div>

            <div className={styles.field}>
              <Select
                id="category-parent"
                label="Categoría principal"
                value={parentId}
                onChange={setParentId}
                options={parentOptions}
                disabled={submitting}
              />
              <small>
                Déjalo sin categoría principal si quieres crear
                una categoría independiente.
              </small>
            </div>
          </>
        )}

        <div className={styles.field}>
          <label htmlFor="category-name">Nombre</label>
          <input
            id="category-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ej. Alimentación"
            minLength={2}
            maxLength={60}
            required
            disabled={submitting}
            autoFocus
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="category-color">Color</label>
          <div className={styles.colorField}>
            <input
              id="category-color"
              type="color"
              value={color}
              onChange={(event) => setColor(event.target.value)}
              disabled={submitting}
            />
            <span>{color.toUpperCase()}</span>
          </div>
        </div>

        <div className={styles.field}>
          <label>Selecciona un icono</label>

          <div className={styles.iconGrid}>
            {CATEGORY_ICONS.map(({ name, label, icon: Icon }) => (
              <button
                key={name}
                type="button"
                className={`${styles.iconOption} ${
                  icon === name ? styles.selectedIcon : ""
                }`}
                onClick={() => setIcon(name)}
                disabled={submitting}
                title={label}
                aria-label={label}
                aria-pressed={icon === name}
              >
                <Icon size={22} strokeWidth={1.8} />
                <span>{label}</span>
              </button>
            ))}
          </div>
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
              : "Crear categoría"}
        </Button>
      </footer>
    </form>
  );
}
