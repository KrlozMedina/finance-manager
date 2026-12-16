
"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./invitation-acceptance.module.scss";
import Button from "@/components/ui/Button";

interface InvitationPreview {
  workspaceId: string;
  workspaceName: string;
  email: string;
  role: string;
  expiresAt: string;
  invitedBy: {
    name: string;
    email: string;
  } | null;
}

type PreviewStatus =
  | "expired"
  | "revoked"
  | "accepted"
  | "declined"
  | "email_mismatch"
  | "workspace_unavailable"
  | "not_found";

type ViewStatus =
  | "loading"
  | "ready"
  | "submitting"
  | "accepted"
  | "declined"
  | "already_accepted"
  | "already_declined"
  | PreviewStatus
  | "error";

interface ApiResponse<T> {
  success?: boolean;
  status?: string;
  message?: string;
  data?: T;
}

const terminalMessages: Record<
  Exclude<PreviewStatus, "accepted" | "declined">,
  { title: string; message: string }
> = {
  expired: {
    title: "Invitación expirada",
    message: "Esta invitación ha superado su fecha de expiración.",
  },
  revoked: {
    title: "Invitación revocada",
    message: "El administrador ha revocado esta invitación.",
  },
  email_mismatch: {
    title: "Correo electrónico diferente",
    message:
      "Tu correo electrónico no coincide con el destinatario de la invitación. Inicia sesión con la cuenta correcta.",
  },
  workspace_unavailable: {
    title: "Workspace no disponible",
    message:
      "El workspace asociado a esta invitación ya no está disponible.",
  },
  not_found: {
    title: "Invitación no disponible",
    message: "El enlace no es válido o la invitación no existe.",
  },
};

function getErrorMessage(payload: unknown): string {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "message" in payload &&
    typeof payload.message === "string"
  ) {
    return payload.message;
  }

  return "Ocurrió un error inesperado. Inténtalo nuevamente.";
}

function isPreviewStatus(status?: string): status is PreviewStatus {
  return (
    status === "expired" ||
    status === "revoked" ||
    status === "accepted" ||
    status === "declined" ||
    status === "email_mismatch" ||
    status === "workspace_unavailable" ||
    status === "not_found"
  );
}

function getRoleLabel(role: string): string {
  const roles: Record<string, string> = {
    OWNER: "Propietario",
    ADMIN: "Administrador",
    EDITOR: "Editor",
    VIEWER: "Visualizador",
  };

  return roles[role] ?? role;
}

function formatDate(date: string): string {
  const parsedDate = new Date(date);

  if (Number.isNaN(parsedDate.getTime())) {
    return "Fecha no disponible";
  }

  return parsedDate.toLocaleString("es-CO", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function InvitationAcceptanceClient({
  token,
}: {
  token: string;
}) {
  const router = useRouter();

  const headingRef = useRef<HTMLHeadingElement>(null);

  const [status, setStatus] = useState<ViewStatus>("loading");
  const [invitation, setInvitation] =
    useState<InvitationPreview | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  // Enfocar el título cuando cambia el estado de la invitación.
  useEffect(() => {
    headingRef.current?.focus();
  }, [status]);

  // Consultar los datos de la invitación.
  useEffect(() => {
    const controller = new AbortController();

    async function loadInvitation() {
      setError("");

      try {
        const response = await fetch(
          `/api/v1/invitations/preview?token=${encodeURIComponent(token)}`,
          {
            method: "GET",
            credentials: "include",
            signal: controller.signal,
            cache: "no-store",
          }
        );

        const payload: ApiResponse<InvitationPreview> =
          await response.json();

        if (!response.ok) {
          if (isPreviewStatus(payload.status)) {
            if (payload.status === "accepted") {
              setStatus("already_accepted");
            } else if (payload.status === "declined") {
              setStatus("already_declined");
            } else {
              setStatus(payload.status);
            }

            setError(payload.message ?? "");
            return;
          }

          throw new Error(getErrorMessage(payload));
        }

        if (!payload.data) {
          throw new Error(
            "La respuesta no contiene los datos de la invitación."
          );
        }

        setInvitation(payload.data);
        setStatus("ready");
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }

        setError(
          err instanceof Error
            ? err.message
            : "No fue posible consultar la invitación."
        );

        setStatus("error");
      }
    }

    loadInvitation();

    return () => controller.abort();
  }, [token, retryCount]);

  function handleRetry() {
    setError("");
    setStatus("loading");
    setRetryCount((current) => current + 1);
  }

  // Aceptar invitación.
  async function handleAccept() {
    if (!invitation || status !== "ready") return;

    setStatus("submitting");
    setError("");
    setNotice("");

    try {
      const response = await fetch("/api/v1/invitations/accept", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({ token }),
      });

      const payload: ApiResponse<{
        workspaceId: string;
        role: string;
      }> = await response.json();

      if (!response.ok || !payload.data?.workspaceId) {
        throw new Error(getErrorMessage(payload));
      }

      const activeResponse = await fetch("/api/v1/workspaces/active", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          workspaceId: payload.data.workspaceId,
        }),
      });

      setNotice(
        activeResponse.ok
          ? "Ya tienes acceso al workspace."
          : "La invitación fue aceptada, pero no se pudo seleccionar el workspace automáticamente. Puedes seleccionarlo desde el dashboard."
      );

      setStatus("accepted");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible aceptar la invitación."
      );

      setStatus("ready");
    }
  }

  // Rechazar invitación.
  async function handleDecline() {
    if (status !== "ready") return;

    setStatus("submitting");
    setError("");

    try {
      const response = await fetch("/api/v1/invitations/decline", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({ token }),
      });

      const payload: ApiResponse<unknown> = await response.json();

      if (!response.ok) {
        throw new Error(getErrorMessage(payload));
      }

      setStatus("declined");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible rechazar la invitación."
      );

      setStatus("ready");
    }
  }

  function goToDashboard() {
    router.replace("/dashboard");
    router.refresh();
  }

  // Estado de carga.
  if (status === "loading") {
    return (
      <main className={styles.page}>
        <section
          className={styles.card}
          aria-live="polite"
          aria-busy="true"
        >
          <div className={styles.loading}>
            <span className={styles.spinner} aria-hidden="true" />
            <p>Consultando invitación...</p>
          </div>
        </section>
      </main>
    );
  }

  // Error de consulta.
  if (status === "error") {
    return (
      <main className={styles.page}>
        <section className={styles.card}>
          <div
            className={styles.statusIcon}
            data-variant="error"
            aria-hidden="true"
          >
            !
          </div>

          <h1
            ref={headingRef}
            tabIndex={-1}
            className={styles.title}
          >
            No se pudo consultar la invitación
          </h1>

          <p className={styles.errorMessage} role="alert">
            {error}
          </p>

          <div className={styles.actions}>
            <Button
              type="button"
              className={styles.primaryButton}
              onClick={handleRetry}
            >
              Reintentar
            </Button>

            <Button
              type="button"
              className={styles.secondaryButton}
              onClick={goToDashboard}
            >
              Ir al dashboard
            </Button>
          </div>
        </section>
      </main>
    );
  }

  // Resultado de aceptación o rechazo.
  if (status === "accepted" || status === "declined") {
    const wasAccepted = status === "accepted";

    return (
      <main className={styles.page}>
        <section className={styles.card}>
          <div
            className={styles.statusIcon}
            data-variant={wasAccepted ? "success" : "neutral"}
            aria-hidden="true"
          >
            {wasAccepted ? "✓" : "–"}
          </div>

          <h1
            ref={headingRef}
            tabIndex={-1}
            className={styles.title}
          >
            {wasAccepted
              ? "¡Invitación aceptada!"
              : "Invitación rechazada"}
          </h1>

          <p
            className={styles.description}
            role="status"
            aria-live="polite"
          >
            {wasAccepted
              ? notice
              : "Has rechazado la invitación al workspace."}
          </p>

          <div className={styles.actions}>
            <Button
              type="button"
              className={styles.primaryButton}
              onClick={goToDashboard}
            >
              Ir al dashboard
            </Button>
          </div>
        </section>
      </main>
    );
  }

  // Estados terminales de la invitación.
  if (
    status === "already_accepted" ||
    status === "already_declined" ||
    status === "expired" ||
    status === "revoked" ||
    status === "email_mismatch" ||
    status === "workspace_unavailable" ||
    status === "not_found"
  ) {
    const isAlreadyAccepted = status === "already_accepted";
    const isAlreadyDeclined = status === "already_declined";

    const terminal = isAlreadyAccepted
      ? {
          title: "Invitación ya aceptada",
          message: "Esta invitación ya fue aceptada anteriormente.",
        }
      : isAlreadyDeclined
        ? {
            title: "Invitación ya rechazada",
            message: "Esta invitación ya fue rechazada anteriormente.",
          }
        : terminalMessages[status];

    const isError =
      status === "expired" ||
      status === "revoked" ||
      status === "email_mismatch" ||
      status === "workspace_unavailable" ||
      status === "not_found";

    return (
      <main className={styles.page}>
        <section className={styles.card}>
          <div
            className={styles.statusIcon}
            data-variant={isError ? "error" : "neutral"}
            aria-hidden="true"
          >
            {isError ? "!" : "i"}
          </div>

          <h1
            ref={headingRef}
            tabIndex={-1}
            className={styles.title}
          >
            {terminal.title}
          </h1>

          <p
            className={isError ? styles.errorMessage : styles.description}
            role={isError ? "alert" : "status"}
          >
            {error || terminal.message}
          </p>

          <div className={styles.actions}>
            <Button
              type="button"
              className={styles.primaryButton}
              onClick={goToDashboard}
            >
              Ir al dashboard
            </Button>
          </div>
        </section>
      </main>
    );
  }

  // Invitación disponible.
  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <div className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true">
            FM
          </span>
          <span>Finance Manager</span>
        </div>

        <header className={styles.header}>
          <span className={styles.eyebrow}>
            INVITACIÓN A WORKSPACE
          </span>

          <h1
            ref={headingRef}
            tabIndex={-1}
            className={styles.title}
          >
            Has sido invitado
          </h1>

          <p className={styles.description}>
            Revisa los detalles de la invitación antes de confirmar tu
            participación.
          </p>
        </header>

        {invitation && (
          <section
            className={styles.workspace}
            aria-labelledby="workspace-name"
          >
            <h2
              id="workspace-name"
              className={styles.workspaceName}
            >
              {invitation.workspaceName}
            </h2>

            <dl className={styles.details}>
              <div className={styles.detail}>
                <dt>Correo invitado</dt>
                <dd>{invitation.email}</dd>
              </div>

              <div className={styles.detail}>
                <dt>Rol asignado</dt>
                <dd>
                  <span className={styles.role}>
                    {getRoleLabel(invitation.role)}
                  </span>
                </dd>
              </div>

              <div className={styles.detail}>
                <dt>Invitado por</dt>
                <dd>
                  {invitation.invitedBy?.name ??
                    invitation.invitedBy?.email ??
                    "Usuario de Finance Manager"}
                </dd>
              </div>

              <div className={styles.detail}>
                <dt>Fecha de expiración</dt>
                <dd>{formatDate(invitation.expiresAt)}</dd>
              </div>
            </dl>
          </section>
        )}

        {error && (
          <p
            className={styles.errorMessage}
            role="alert"
            aria-live="assertive"
          >
            {error}
          </p>
        )}

        {status === "submitting" && (
          <p role="status" aria-live="polite">
            Procesando tu solicitud. Por favor, espera...
          </p>
        )}

        <div className={styles.actions}>
          <Button
            type="button"
            className={styles.primaryButton}
            onClick={handleAccept}
            disabled={status === "submitting"}
          >
            {status === "submitting"
              ? "Procesando..."
              : "Aceptar invitación"}
          </Button>

          <Button
            type="button"
            className={styles.secondaryButton}
            onClick={handleDecline}
            disabled={status === "submitting"}
          >
            Rechazar
          </Button>
        </div>

        <footer className={styles.footer}>
          Al aceptar, obtendrás acceso al workspace con el rol indicado.
        </footer>
      </section>
    </main>
  );
}
