
"use client";

import Link from "next/link";
import { useWorkspace } from "@/contexts/WorkspaceProvider";

import styles from "./workspaces.module.scss";
import LoadingState from "@/components/shared/LoadingState";
import ErrorState from "@/components/shared/ErrorState";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/shared/EmptyState";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import { useRouter } from "next/navigation";

const ROLE_LABELS = {
  OWNER: "Propietario",
  ADMIN: "Administrador",
  EDITOR: "Editor",
  VIEWER: "Visualizador",
} as const;

export default function WorkspacesPage() {
  const {
    workspaces,
    activeWorkspace,
    isLoading,
    error,
    selectWorkspace,
    refreshWorkspaces,
  } = useWorkspace();

  const router = useRouter();

  const handleSelectWorkspace = async (workspaceId: string) => {
    try {
      await selectWorkspace(workspaceId);
    } catch {
      // El error ya es gestionado por WorkspaceProvider.
    }
  };

  if (isLoading) {
    return <LoadingState />;
  }

  if (error && workspaces.length === 0) {
    return (
      <ErrorState
        title="No fue posible cargar los workspaces"
        message={error}
        onRetry={refreshWorkspaces}
      />
    );
  }

  return (
    <section className={styles.workspaces}>
      <header className={styles.workspaces__header}>
        <div>
          <h1 className={styles.workspaces__title}>Workspaces</h1>
          <p className={styles.workspaces__description}>
            Administra tus espacios de trabajo y los que compartes
            con otros usuarios.
          </p>
        </div>

        <Link href="/workspaces/create">
          <Button>Crear workspace</Button>
        </Link>
      </header>

      {error && (
        <div className={styles.workspaces__error} role="alert">
          {error}
        </div>
      )}

      {workspaces.length === 0 ? (
        <EmptyState
          title="No tienes workspaces"
          description="Crea tu primer espacio de trabajo para comenzar a organizar tus finanzas."
          onAction={() => router.push("/workspaces/create")}
        />
      ) : (
        <div className={styles.workspaces__grid}>
          {workspaces.map((workspace) => {
            const isActive = activeWorkspace?.id === workspace.id;

            return (
              <Card key={workspace.id}>
                <article className={styles.workspace}>
                  <div className={styles.workspace__header}>
                    <div>
                      <h2 className={styles.workspace__name}>
                        {workspace.name}
                      </h2>
                      <p className={styles.workspace__type}>
                        {workspace.type === "personal"
                          ? "Personal"
                          : "Compartido"}
                      </p>
                    </div>

                    {isActive && (
                      <Badge>Activo</Badge>
                    )}
                  </div>

                  <div className={styles.workspace__details}>
                    <div>
                      <span>Tu rol</span>
                      <strong>{ROLE_LABELS[workspace.role]}</strong>
                    </div>

                    <div>
                      <span>Moneda principal</span>
                      <strong>{workspace.defaultCurrency}</strong>
                    </div>

                    <div>
                      <span>Zona horaria</span>
                      <strong>{workspace.settings.timezone}</strong>
                    </div>
                  </div>

                  <div className={styles.workspace__actions}>
                    {!isActive && (
                      <Button
                        onClick={() =>
                          handleSelectWorkspace(workspace.id)
                        }
                      >
                        Seleccionar
                      </Button>
                    )}

                    <Link
                      href={`/workspaces/${workspace.id}`}
                      className={styles.workspace__manage}
                    >
                      Administrar
                    </Link>
                  </div>
                </article>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
