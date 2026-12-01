
"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";

import { useWorkspace } from "@/contexts/WorkspaceProvider";
import Input from "@/components/ui/Input/Input";
import Select from "@/components/ui/Select/Select";
import ConfirmDialog from "@/components/ui/ConfirmDialog/ConfirmDialog";

import type { WorkspaceRole } from "@/types/workspace.types";

import styles from "./workspace-settings.module.scss";
import LoadingState from "@/components/shared/LoadingState";
import ErrorState from "@/components/shared/ErrorState";
import Button from "@/components/ui/Button";

interface WorkspaceDetails {
  id: string;
  name: string;
  type: "personal" | "shared";
  defaultCurrency: string;
  settings: {
    timezone: string;
    allowMemberInvites: boolean;
  };
  role: WorkspaceRole;
}

interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

const CURRENCY_OPTIONS = [
  { value: "COP", label: "COP - Peso colombiano" },
  { value: "USD", label: "USD - Dólar estadounidense" },
  { value: "EUR", label: "EUR - Euro" },
  { value: "MXN", label: "MXN - Peso mexicano" },
  { value: "GBP", label: "GBP - Libra esterlina" },
];

export default function WorkspaceSettingsPage() {
  const params = useParams<{ workspaceId: string }>();
  const router = useRouter();

  const workspaceId = params.workspaceId;

  const { refreshWorkspaces } = useWorkspace();

  const [workspace, setWorkspace] = useState<WorkspaceDetails | null>(null);
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("COP");
  const [timezone, setTimezone] = useState("America/Bogota");
  const [allowMemberInvites, setAllowMemberInvites] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const canUpdate = workspace?.role === "OWNER" ||
    workspace?.role === "ADMIN";

  const isOwner = workspace?.role === "OWNER";
  const isShared = workspace?.type === "shared";

  const loadWorkspace = useCallback(async (signal?: AbortSignal) => {
    try {
      setIsLoading(true);
      setError(null);

      const response = await fetch(
        `/api/v1/workspaces/${workspaceId}`,
        {
          method: "GET",
          credentials: "include",
          cache: "no-store",
          signal,
        }
      );

      const result: ApiResponse<WorkspaceDetails> = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message ?? "No fue posible consultar el workspace."
        );
      }

      setWorkspace(result.data);
      setName(result.data.name);
      setCurrency(result.data.defaultCurrency);
      setTimezone(result.data.settings.timezone);
      setAllowMemberInvites(
        result.data.settings.allowMemberInvites
      );
    } catch (err) {
      if (signal?.aborted) return;

      setError(
        err instanceof Error
          ? err.message
          : "Error al cargar el workspace."
      );
    } finally {
      if (!signal?.aborted) {
        setIsLoading(false);
      }
    }
  }, [workspaceId]);

  useEffect(() => {
    const controller = new AbortController();

    const synchronize = async () => {
      await Promise.resolve();

      if (!controller.signal.aborted) {
        void loadWorkspace(controller.signal);
      }
    };

    void synchronize();

    return () => {
      controller.abort();
    };
  }, [loadWorkspace]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!canUpdate) return;

    const normalizedName = name.trim();
    const normalizedCurrency = currency.trim().toUpperCase();
    const normalizedTimezone = timezone.trim();

    if (normalizedName.length < 2 || normalizedName.length > 100) {
      setError("El nombre debe tener entre 2 y 100 caracteres.");
      return;
    }

    if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
      setError("La moneda debe tener un código de tres letras.");
      return;
    }

    if (!normalizedTimezone) {
      setError("Debes indicar una zona horaria.");
      return;
    }

    try {
      setIsSaving(true);
      setError(null);
      setSuccess(null);

      const response = await fetch(
        `/api/v1/workspaces/${workspaceId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({
            name: normalizedName,
            defaultCurrency: normalizedCurrency,
            settings: {
              timezone: normalizedTimezone,
              allowMemberInvites,
            },
          }),
        }
      );

      const result: ApiResponse<WorkspaceDetails> =
        await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message ?? "No fue posible actualizar el workspace."
        );
      }

      await loadWorkspace();
      await refreshWorkspaces();

      setSuccess("Workspace actualizado correctamente.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Error al actualizar el workspace."
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!isOwner || !isShared) return;

    try {
      setIsDeleting(true);
      setError(null);

      const response = await fetch(
        `/api/v1/workspaces/${workspaceId}`,
        {
          method: "DELETE",
          credentials: "include",
        }
      );

      const result: ApiResponse<unknown> = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message ?? "No fue posible eliminar el workspace."
        );
      }

      await refreshWorkspaces();

      router.push("/workspaces");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Error al eliminar el workspace."
      );

      setShowDeleteDialog(false);
    } finally {
      setIsDeleting(false);
    }
  };

  if (isLoading) {
    return <LoadingState />;
  }

  if (error && !workspace) {
    return (
      <ErrorState
        title="No fue posible cargar el workspace"
        message={error}
        onRetry={() => void loadWorkspace()}
      />
    );
  }

  if (!workspace) return null;

  return (
    <section className={styles.workspaceSettings}>
      <header className={styles.workspaceSettings__header}>
        <div>
          <Link
            href="/workspaces"
            className={styles.workspaceSettings__back}
          >
            ← Volver a Workspaces
          </Link>

          <h1 className={styles.workspaceSettings__title}>
            Configuración del workspace
          </h1>

          <p className={styles.workspaceSettings__description}>
            Administra la información y las preferencias de este espacio.
          </p>
        </div>
      </header>

      <div className={styles.workspaceSettings__metadata}>
        <span>
          Tipo: <strong>{isShared ? "Compartido" : "Personal"}</strong>
        </span>

        <span>
          Tu rol: <strong>{workspace.role}</strong>
        </span>
      </div>

      {isShared && (
        <nav
          className={styles.workspaceSettings__navigation}
          aria-label="Secciones del workspace"
        >
          <Link
            href={`/workspaces/${workspaceId}`}
            className={`${styles.workspaceSettings__navigationLink} ${styles["workspaceSettings__navigationLink--active"]}`}
            aria-current="page"
          >
            General
          </Link>

          <Link
            href={`/workspaces/${workspaceId}/members`}
            className={styles.workspaceSettings__navigationLink}
          >
            Miembros
          </Link>
        </nav>
      )}

      <form
        className={styles.workspaceSettings__form}
        onSubmit={handleSubmit}
      >
        <section className={styles.workspaceSettings__section}>
          <div className={styles.workspaceSettings__sectionHeader}>
            <h2>Información general</h2>
            <p>Datos principales del espacio de trabajo.</p>
          </div>

          <Input
            label="Nombre del workspace"
            name="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={100}
            required
            disabled={!canUpdate}
          />

          <Select
            label="Moneda principal"
            name="defaultCurrency"
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
            options={CURRENCY_OPTIONS}
            disabled={!canUpdate}
          />
        </section>

        <section className={styles.workspaceSettings__section}>
          <div className={styles.workspaceSettings__sectionHeader}>
            <h2>Configuración regional</h2>
            <p>Preferencias de fecha y hora para este workspace.</p>
          </div>

          <Input
            label="Zona horaria"
            name="timezone"
            value={timezone}
            onChange={(event) => setTimezone(event.target.value)}
            helperText="Ejemplo: America/Bogota"
            required
            disabled={!canUpdate}
          />
        </section>

        <section className={styles.workspaceSettings__section}>
          <div className={styles.workspaceSettings__sectionHeader}>
            <h2>Permisos</h2>
            <p>Controla quién puede invitar nuevos miembros.</p>
          </div>

          <label className={styles.workspaceSettings__checkbox}>
            <input
              type="checkbox"
              checked={allowMemberInvites}
              onChange={(event) =>
                setAllowMemberInvites(event.target.checked)
              }
              disabled={!canUpdate}
            />

            <span>
              <strong>Permitir invitaciones de miembros</strong>
              <small>
                Los miembros autorizados podrán invitar a otras personas
                al workspace.
              </small>
            </span>
          </label>
        </section>

        {error && (
          <div className={styles.workspaceSettings__error} role="alert">
            {error}
          </div>
        )}

        {success && (
          <div className={styles.workspaceSettings__success} role="status">
            {success}
          </div>
        )}

        {canUpdate && (
          <div className={styles.workspaceSettings__actions}>
            <Button type="submit" disabled={isSaving}>
              {isSaving ? "Guardando..." : "Guardar cambios"}
            </Button>
          </div>
        )}
      </form>

      {isOwner && isShared && (
        <section className={styles.workspaceSettings__dangerZone}>
          <div>
            <h2>Zona de peligro</h2>
            <p>
              Eliminar este workspace revocará sus invitaciones pendientes.
              Esta acción no se puede deshacer.
            </p>
          </div>

          <Button
            type="button"
            variant="danger"
            onClick={() => setShowDeleteDialog(true)}
          >
            Eliminar workspace
          </Button>
        </section>
      )}

      <ConfirmDialog
        isOpen={showDeleteDialog}
        onClose={() => setShowDeleteDialog(false)}
        onConfirm={handleDelete}
        title="Eliminar workspace"
        message={`¿Estás seguro de eliminar "${workspace.name}"? Esta acción no se puede deshacer.`}
        confirmText="Eliminar"
        cancelText="Cancelar"
        variant="danger"
        loading={isDeleting}
      />
    </section>
  );
}
