
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useWorkspace } from "@/contexts/WorkspaceProvider";
import styles from "./WorkspaceSelector.module.scss";

export default function WorkspaceSelector() {
  const router = useRouter();

  const {
    workspaces,
    activeWorkspace,
    isLoading,
    error,
    selectWorkspace,
  } = useWorkspace();

  const [changing, setChanging] = useState(false);
  const [changeError, setChangeError] = useState<string | null>(null);

  const handleChange = async (workspaceId: string) => {
    if (
      !workspaceId ||
      workspaceId === activeWorkspace?.id ||
      changing
    ) {
      return;
    }

    try {
      setChanging(true);
      setChangeError(null);

      await selectWorkspace(workspaceId);

      router.refresh();
    } catch (error) {
      console.error("[WorkspaceSelector]", error);

      setChangeError(
        error instanceof Error
          ? error.message
          : "No fue posible cambiar el workspace."
      );
    } finally {
      setChanging(false);
    }
  };

  if (isLoading) {
    return (
      <div className={styles.selector} role="status" aria-live="polite">
        <span className={styles.loading}>
          Cargando workspace...
        </span>
      </div>
    );
  }

  if (error || !activeWorkspace) {
    return (
      <div className={styles.selector}>
        <span className={styles.error} role="alert">
          {error ?? "Sin workspace activo"}
        </span>
      </div>
    );
  }

  return (
    <div
      className={styles.selector}
      aria-busy={changing}
    >
      <div className={styles.info}>
        <span className={styles.label}>WORKSPACE</span>

        <strong
          className={styles.name}
          title={activeWorkspace.name}
        >
          {activeWorkspace.name}
        </strong>

        <span className={styles.type}>
          {activeWorkspace.type === "personal"
            ? "Personal"
            : "Compartido"}
        </span>
      </div>

      {workspaces.length > 1 && (
        <select
          className={styles.select}
          value={activeWorkspace.id}
          disabled={changing}
          onChange={(event) => {
            void handleChange(event.target.value);
          }}
          aria-label={`Workspace activo: ${activeWorkspace.name}. Cambiar workspace`}
        >
          {workspaces.map((workspace) => (
            <option key={workspace.id} value={workspace.id}>
              {workspace.name}
            </option>
          ))}
        </select>
      )}

      {changing && (
        <span className={styles.loading} role="status" aria-live="polite">
          Cambiando...
        </span>
      )}

      {changeError && (
        <span className={styles.error} role="alert">
          {changeError}
        </span>
      )}
    </div>
  );
}
