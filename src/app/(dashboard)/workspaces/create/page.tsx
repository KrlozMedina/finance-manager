
"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { useWorkspace } from "@/contexts/WorkspaceProvider";

import styles from "./create-workspace.module.scss";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import CurrencySelect from "@/components/common/CurrencySelect/CurrencySelect";

export default function CreateWorkspacePage() {
  const router = useRouter();
  const { refreshWorkspaces, selectWorkspace } = useWorkspace();

  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("COP");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const normalizedName = name.trim();
    const normalizedCurrency = currency.trim().toUpperCase();

    if (normalizedName.length < 2 || normalizedName.length > 100) {
      setError("El nombre debe tener entre 2 y 100 caracteres.");
      return;
    }

    if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
      setError("La moneda debe ser un código válido de tres letras.");
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      const response = await fetch("/api/v1/workspaces", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          name: normalizedName,
          defaultCurrency: normalizedCurrency,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message ?? "No se pudo crear el workspace."
        );
      }

      await refreshWorkspaces();
      await selectWorkspace(result.data.id);

      router.push("/workspaces");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error al crear el workspace."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className={styles.createWorkspace}>
      <header className={styles.createWorkspace__header}>
        <div>
          <Link
            href="/workspaces"
            className={styles.createWorkspace__back}
          >
            ← Volver a Workspaces
          </Link>

          <h1 className={styles.createWorkspace__title}>
            Crear workspace
          </h1>

          <p className={styles.createWorkspace__description}>
            Crea un espacio para organizar tus finanzas con otras personas.
          </p>
        </div>
      </header>

      <form
        className={styles.createWorkspace__form}
        onSubmit={handleSubmit}
      >
        <div className={styles.createWorkspace__field}>
          <Input
            label="Nombre del workspace"
            name="name"
            placeholder="Ej. Finanzas familiares"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={100}
          />

          <span className={styles.createWorkspace__hint}>
            Utiliza un nombre que identifique este espacio financiero.
          </span>
        </div>

        <div className={styles.createWorkspace__field}>
          <label htmlFor="workspace-currency">
            Moneda principal
          </label>

          <CurrencySelect
            id="workspace-currency"
            value={currency}
            onChange={setCurrency}
            disabled={isSubmitting}
            placeholder="Buscar moneda..."
          />

          <span className={styles.createWorkspace__hint}>
            Selecciona la moneda principal de este workspace.
          </span>
        </div>

        <div className={styles.createWorkspace__notice}>
          <strong>Configuración inicial</strong>
          <p>Zona horaria: America/Bogota</p>
          <p>Permisos para invitar miembros: deshabilitados</p>
          <p>Tu rol inicial: Propietario</p>
        </div>

        {error && (
          <div
            className={styles.createWorkspace__error}
            role="alert"
          >
            {error}
          </div>
        )}

        <div className={styles.createWorkspace__actions}>
          <Button
            type="button"
            variant="secondary"
            onClick={() => router.push("/workspaces")}
            disabled={isSubmitting}
          >
            Cancelar
          </Button>

          <Button
            type="submit"
            disabled={isSubmitting}
          >
            {isSubmitting ? "Creando..." : "Crear workspace"}
          </Button>
        </div>
      </form>
    </section>
  );
}
