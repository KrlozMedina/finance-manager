
"use client";

import { useState } from "react";

import Button from "@/components/ui/Button/Button";
import Input from "@/components/ui/Input/Input";
import Select from "@/components/ui/Select/Select";

interface InvitationFormProps {
  workspaceId: string;
  userRole: "OWNER" | "ADMIN" | "EDITOR" | "VIEWER";
  allowMemberInvites: boolean;
  onInvitationCreated?: () => void;
}

type InvitationRole = "ADMIN" | "EDITOR" | "VIEWER";

interface InvitationResponse {
  success: boolean;
  message?: string;
  data?: {
    id: string;
    email: string;
    role: InvitationRole;
    status: string;
    expiresAt: string;
    invitationUrl: string;
  };
}

export default function InvitationForm({
  workspaceId,
  userRole,
  allowMemberInvites,
  onInvitationCreated,
}: InvitationFormProps) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InvitationRole>("VIEWER");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invitationUrl, setInvitationUrl] = useState<string | null>(null);
  const [copySuccess, setCopySuccess] = useState(false);

  const isOwner = userRole === "OWNER";

  const canInvite =
    isOwner || (userRole === "ADMIN" && allowMemberInvites);

  const roleOptions = [
    ...(isOwner
      ? [{ value: "ADMIN", label: "Administrador" }]
      : []),
    { value: "EDITOR", label: "Editor" },
    { value: "VIEWER", label: "Visualizador" },
  ];

  const handleSubmit = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (!canInvite || isSubmitting) return;

    setIsSubmitting(true);
    setError(null);
    setInvitationUrl(null);
    setCopySuccess(false);

    try {
      const response = await fetch(
        `/api/v1/workspaces/${workspaceId}/invitations`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            email: email.trim(),
            role,
          }),
        }
      );

      const result: InvitationResponse = await response.json();

      if (!response.ok || !result.success || !result.data?.invitationUrl) {
        throw new Error(
          result.message || "No fue posible crear la invitación."
        );
      }

      setInvitationUrl(result.data.invitationUrl);
      setEmail("");

      onInvitationCreated?.();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error inesperado."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!invitationUrl) return;

    try {
      await navigator.clipboard.writeText(invitationUrl);
      setCopySuccess(true);
      setError(null);
    } catch {
      setCopySuccess(false);
      setError(
        "No fue posible copiar automáticamente. Selecciona el enlace y cópialo manualmente."
      );
    }
  };

  if (!canInvite) {
    return null;
  }

  return (
    <section>
      <h2>Invitar miembros</h2>

      <form onSubmit={handleSubmit}>
        <Input
          label="Correo electrónico"
          type="email"
          placeholder="usuario@ejemplo.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />

        <Select
          label="Rol"
          value={role}
          onChange={(event) =>
            setRole(event.target.value as InvitationRole)
          }
          options={roleOptions}
        />

        <Button
          type="submit"
          disabled={isSubmitting || !email.trim()}
          loading={isSubmitting}
        >
          {isSubmitting ? "Creando invitación..." : "Crear invitación"}
        </Button>
      </form>

      {error && (
        <p role="alert">
          {error}
        </p>
      )}

      {invitationUrl && (
        <div>
          <h3>Invitación creada correctamente</h3>

          <p>
            La invitación no se envía automáticamente por correo.
            Comparte este enlace con la persona invitada.
            Tiene una vigencia de 7 días.
          </p>

          <Input
            label="Enlace de invitación"
            value={invitationUrl}
            readOnly
            onFocus={(event) => event.currentTarget.select()}
          />

          <Button type="button" onClick={handleCopy}>
            {copySuccess ? "Enlace copiado" : "Copiar enlace"}
          </Button>
        </div>
      )}
    </section>
  );
}
