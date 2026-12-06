
"use client";

import { useCallback, useEffect, useState } from "react";

import LoadingState from "@/components/shared/LoadingState";
import EmptyState from "@/components/shared/EmptyState";
import ErrorState from "@/components/shared/ErrorState";
import ConfirmDialog from "@/components/ui/ConfirmDialog/ConfirmDialog";
import styles from "./InvitationList.module.scss";
import Button from "@/components/ui/Button";

interface Invitation {
  _id: string;
  email: string;
  role: "ADMIN" | "EDITOR" | "VIEWER";
  expiresAt: string;
  createdAt: string;
  regeneratedAt?: string | null;
  regenerationCount?: number;
}

interface InvitationsResponse {
  success: boolean;
  message?: string;
  data: Invitation[];
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

interface RegenerateInvitationResponse {
  success: boolean;
  message?: string;
  data?: {
    invitationUrl: string;
  };
}

interface InvitationListProps {
  workspaceId: string;
  canManageInvitations: boolean;
}

const roleLabels: Record<Invitation["role"], string> = {
  ADMIN: "Administrador",
  EDITOR: "Editor",
  VIEWER: "Visualizador",
};

function formatDate(date: string) {
  const parsedDate = new Date(date);

  if (Number.isNaN(parsedDate.getTime())) return "—";

  return new Intl.DateTimeFormat("es-CO", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsedDate);
}

export default function InvitationList({
  workspaceId,
  canManageInvitations,
}: InvitationListProps) {
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedInvitation, setSelectedInvitation] =
    useState<Invitation | null>(null);

  const [selectedForRegeneration, setSelectedForRegeneration] =
    useState<Invitation | null>(null);

  const [isRevoking, setIsRevoking] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);

  const [generatedLinks, setGeneratedLinks] = useState<
    Record<string, string>
  >({});

  const [copiedInvitationId, setCopiedInvitationId] =
    useState<string | null>(null);

  const loadInvitations = useCallback(
    async (signal?: AbortSignal) => {
      try {
        setIsLoading(true);
        setError(null);

        const response = await fetch(
          `/api/v1/workspaces/${workspaceId}/invitations?page=1&limit=100`,
          {
            method: "GET",
            credentials: "include",
            cache: "no-store",
            signal,
          },
        );

        const result: InvitationsResponse = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.message || "No fue posible cargar las invitaciones.",
          );
        }

        setInvitations(result.data ?? []);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;

        setError(
          err instanceof Error
            ? err.message
            : "Ocurrió un error inesperado.",
        );
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [workspaceId],
  );

  useEffect(() => {
    const controller = new AbortController();

    const synchronize = async () => {
      await Promise.resolve();

      if (!controller.signal.aborted) {
        void loadInvitations(controller.signal);
      }
    };

    void synchronize();

    return () => controller.abort();
  }, [loadInvitations]);

  const handleRevoke = async () => {
    if (!selectedInvitation || !canManageInvitations) return;

    try {
      setIsRevoking(true);
      setError(null);

      const response = await fetch(
        `/api/v1/workspaces/${workspaceId}/invitations/${selectedInvitation._id}`,
        {
          method: "DELETE",
          credentials: "include",
        },
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "No fue posible revocar la invitación.",
        );
      }

      setGeneratedLinks((current) => {
        const updated = { ...current };
        delete updated[selectedInvitation._id];
        return updated;
      });

      setSelectedInvitation(null);

      await loadInvitations();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error inesperado.",
      );

      setSelectedInvitation(null);
    } finally {
      setIsRevoking(false);
    }
  };

  const handleRegenerate = async () => {
    if (!selectedForRegeneration || !canManageInvitations) return;

    const invitation = selectedForRegeneration;

    try {
      setIsRegenerating(true);
      setError(null);

      const response = await fetch(
        `/api/v1/workspaces/${workspaceId}/invitations/${invitation._id}/regenerate`,
        {
          method: "POST",
          credentials: "include",
        },
      );

      const result: RegenerateInvitationResponse =
        await response.json();

      if (!response.ok || !result.success || !result.data?.invitationUrl) {
        throw new Error(
          result.message || "No fue posible regenerar el enlace.",
        );
      }

      setGeneratedLinks((current) => ({
        ...current,
        [invitation._id]: result.data!.invitationUrl,
      }));

      setCopiedInvitationId(null);
      setSelectedForRegeneration(null);

      try {
        await navigator.clipboard.writeText(result.data.invitationUrl);
        setCopiedInvitationId(invitation._id);
      } catch {
        // El enlace permanece visible para copiarlo manualmente.
      }

      await loadInvitations();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error inesperado.",
      );

      setSelectedForRegeneration(null);
    } finally {
      setIsRegenerating(false);
    }
  };

  const handleCopyLink = async (invitationId: string) => {
    const invitationUrl = generatedLinks[invitationId];

    if (!invitationUrl) return;

    try {
      await navigator.clipboard.writeText(invitationUrl);
      setCopiedInvitationId(invitationId);
      setError(null);
    } catch {
      setError(
        "No fue posible copiar el enlace. Puedes seleccionarlo y copiarlo manualmente.",
      );
    }
  };

  if (isLoading) {
    return <LoadingState />;
  }

  if (error && invitations.length === 0) {
    return (
      <ErrorState
        title="Error al cargar las invitaciones"
        message={error}
        onRetry={() => void loadInvitations()}
      />
    );
  }

  return (
    <section className={styles.container}>
      <header className={styles.header}>
        <h2>Invitaciones pendientes</h2>
        <p>
          Personas que todavía no han aceptado su invitación al workspace.
        </p>
      </header>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {invitations.length === 0 ? (
        <EmptyState
          title="No hay invitaciones pendientes"
          description="Cuando invites a alguien, aparecerá aquí."
        />
      ) : (
        <div className={styles.list}>
          {invitations.map((invitation) => (
            <article key={invitation._id} className={styles.item}>
              <div className={styles.information}>
                <strong>{invitation.email}</strong>

                <span className={styles.role}>
                  {roleLabels[invitation.role]}
                </span>

                <div className={styles.metadata}>
                  <span>
                    Creada: {formatDate(invitation.createdAt)}
                  </span>

                  <span>
                    Expira: {formatDate(invitation.expiresAt)}
                  </span>

                  {invitation.regeneratedAt && (
                    <span>
                      Último enlace: {formatDate(invitation.regeneratedAt)}
                    </span>
                  )}
                </div>

                {generatedLinks[invitation._id] && (
                  <div className={styles.linkContainer}>
                    <label htmlFor={`invitation-link-${invitation._id}`}>
                      Nuevo enlace de invitación
                    </label>

                    <input
                      id={`invitation-link-${invitation._id}`}
                      className={styles.linkInput}
                      type="text"
                      readOnly
                      value={generatedLinks[invitation._id]}
                      onFocus={(event) => event.currentTarget.select()}
                    />

                    <Button
                      type="button"
                      className={styles.copyButton}
                      onClick={() => void handleCopyLink(invitation._id)}
                    >
                      {copiedInvitationId === invitation._id
                        ? "Copiado"
                        : "Copiar enlace"}
                    </Button>
                  </div>
                )}
              </div>

              <div className={styles.actions}>
                <span className={styles.status}>Pendiente</span>

                {canManageInvitations && (
                  <>
                    <Button
                      type="button"
                      className={styles.regenerateButton}
                      onClick={() =>
                        setSelectedForRegeneration(invitation)
                      }
                    >
                      Generar nuevo enlace
                    </Button>

                    <Button
                      type="button"
                      className={styles.revokeButton}
                      onClick={() => setSelectedInvitation(invitation)}
                    >
                      Revocar
                    </Button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(selectedForRegeneration)}
        onClose={() => setSelectedForRegeneration(null)}
        onConfirm={handleRegenerate}
        title="Generar nuevo enlace"
        message={
          selectedForRegeneration
            ? `¿Deseas generar un nuevo enlace para ${selectedForRegeneration.email}? El enlace anterior dejará de funcionar y la invitación tendrá otros siete días de vigencia.`
            : ""
        }
        confirmText="Generar enlace"
        cancelText="Cancelar"
        variant="primary"
        loading={isRegenerating}
      />

      <ConfirmDialog
        isOpen={Boolean(selectedInvitation)}
        onClose={() => setSelectedInvitation(null)}
        onConfirm={handleRevoke}
        title="Revocar invitación"
        message={
          selectedInvitation
            ? `¿Deseas revocar la invitación enviada a ${selectedInvitation.email}? El enlace dejará de ser válido.`
            : ""
        }
        confirmText="Revocar invitación"
        cancelText="Cancelar"
        variant="danger"
        loading={isRevoking}
      />
    </section>
  );
}
