
"use client";

import { useState } from "react";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import styles from "./MembersList.module.scss";
import Button from "@/components/ui/Button";

export type WorkspaceRole = "OWNER" | "ADMIN" | "EDITOR" | "VIEWER";

export interface WorkspaceMember {
  id: string;
  name: string;
  email: string;
  avatar?: string | null;
  userStatus: string;
  role: WorkspaceRole;
  membershipStatus: "active" | "suspended" | "invited";
  joinedAt?: string | null;
  createdAt: string;
}

interface MembersPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface MembersListProps {
  members: WorkspaceMember[];
  pagination: MembersPagination | null;
  page: number;
  userRole: WorkspaceRole;
  currentUserId: string;
  workspaceId: string;
  onPageChange: (page: number) => void;
  onRefresh: () => void;
}

const roleLabels: Record<WorkspaceRole, string> = {
  OWNER: "Propietario",
  ADMIN: "Administrador",
  EDITOR: "Editor",
  VIEWER: "Visualizador",
};

const statusLabels: Record<
  WorkspaceMember["membershipStatus"],
  string
> = {
  active: "Activo",
  suspended: "Suspendido",
  invited: "Invitado",
};

const ownerRoles: WorkspaceRole[] = ["ADMIN", "EDITOR", "VIEWER"];
const adminRoles: WorkspaceRole[] = ["EDITOR", "VIEWER"];

function getInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

function formatDate(date?: string | null) {
  if (!date) return "—";

  const parsedDate = new Date(date);

  if (Number.isNaN(parsedDate.getTime())) return "—";

  return new Intl.DateTimeFormat("es-CO", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsedDate);
}

export default function MembersList({
  members,
  pagination,
  page,
  userRole,
  currentUserId,
  workspaceId,
  onPageChange,
  onRefresh,
}: MembersListProps) {
  const [updatingMemberId, setUpdatingMemberId] = useState<string | null>(
    null,
  );
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(
    null,
  );
  const [selectedMember, setSelectedMember] =
    useState<WorkspaceMember | null>(null);
  const [error, setError] = useState<string | null>(null);

  const availableRoles =
    userRole === "OWNER"
      ? ownerRoles
      : userRole === "ADMIN"
        ? adminRoles
        : [];

  const canEditMember = (member: WorkspaceMember) => {
    if (
      member.membershipStatus !== "active" ||
      member.id === currentUserId
    ) {
      return false;
    }

    if (userRole === "OWNER") {
      return member.role !== "OWNER";
    }

    if (userRole === "ADMIN") {
      return member.role === "EDITOR" || member.role === "VIEWER";
    }

    return false;
  };

  const canRemoveMember = (member: WorkspaceMember) => {
    if (
      member.membershipStatus !== "active" ||
      member.id === currentUserId
    ) {
      return false;
    }

    if (userRole === "OWNER") {
      return member.role !== "OWNER";
    }

    if (userRole === "ADMIN") {
      return member.role === "EDITOR" || member.role === "VIEWER";
    }

    return false;
  };

  const handleRoleChange = async (
    member: WorkspaceMember,
    newRole: WorkspaceRole,
  ) => {
    if (
      newRole === member.role ||
      !availableRoles.includes(newRole) ||
      !canEditMember(member)
    ) {
      return;
    }

    try {
      setUpdatingMemberId(member.id);
      setError(null);

      const response = await fetch(
        `/api/v1/workspaces/${workspaceId}/members/${member.id}`,
        {
          method: "PATCH",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ role: newRole }),
        },
      );

      const result = await response.json();

      if (!response.ok || result.success === false) {
        throw new Error(
          result.message || "No fue posible actualizar el rol.",
        );
      }

      onRefresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error inesperado.",
      );
    } finally {
      setUpdatingMemberId(null);
    }
  };

  const handleRemoveMember = async () => {
    if (!selectedMember || !canRemoveMember(selectedMember)) return;

    try {
      setRemovingMemberId(selectedMember.id);
      setError(null);

      const response = await fetch(
        `/api/v1/workspaces/${workspaceId}/members/${selectedMember.id}`,
        {
          method: "DELETE",
          credentials: "include",
        },
      );

      const result = await response.json();

      if (!response.ok || result.success === false) {
        throw new Error(
          result.message || "No fue posible retirar al miembro.",
        );
      }

      setSelectedMember(null);
      onRefresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error inesperado.",
      );
    } finally {
      setRemovingMemberId(null);
    }
  };

  return (
    <>
      {error && (
        <p className={styles.errorMessage} role="alert">
          {error}
        </p>
      )}

      <div className={styles.summary}>
        <span>
          Total de miembros:{" "}
          <strong className={styles.total}>
            {pagination?.total ?? members.length}
          </strong>
        </span>
      </div>

      <div className={styles.tableContainer}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Miembro</th>
              <th scope="col">Rol</th>
              <th scope="col">Estado</th>
              <th scope="col">Fecha de ingreso</th>
              <th scope="col">Acciones</th>
            </tr>
          </thead>

          <tbody>
            {members.map((member) => (
              <tr key={member.id}>
                <td>
                  <div className={styles.member}>
                    <div className={styles.avatar}>
                      {member.avatar ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={member.avatar}
                          alt={`Avatar de ${member.name}`}
                        />
                      ) : (
                        <span aria-hidden="true">
                          {getInitials(member.name)}
                        </span>
                      )}
                    </div>

                    <div className={styles.memberInfo}>
                      <strong>{member.name}</strong>
                      <span>{member.email}</span>
                    </div>
                  </div>
                </td>

                <td>
                  {canEditMember(member) ? (
                    <select
                      className={styles.roleSelect}
                      value={member.role}
                      disabled={updatingMemberId === member.id}
                      onChange={(event) =>
                        void handleRoleChange(
                          member,
                          event.target.value as WorkspaceRole,
                        )
                      }
                      aria-label={`Cambiar rol de ${member.name}`}
                    >
                      <option value={member.role}>
                        {roleLabels[member.role]}
                      </option>

                      {availableRoles
                        .filter((role) => role !== member.role)
                        .map((role) => (
                          <option key={role} value={role}>
                            {roleLabels[role]}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <span
                      className={`${styles.badge} ${
                        styles[
                          member.role.toLowerCase() as keyof typeof styles
                        ]
                      }`}
                    >
                      {roleLabels[member.role]}
                    </span>
                  )}

                  {updatingMemberId === member.id && (
                    <span className={styles.updatingMessage}>
                      Guardando...
                    </span>
                  )}
                </td>

                <td>
                  <span
                    className={`${styles.badge} ${styles[member.membershipStatus]}`}
                  >
                    {statusLabels[member.membershipStatus]}
                  </span>
                </td>

                <td>{formatDate(member.joinedAt)}</td>

                <td>
                  {canRemoveMember(member) ? (
                    <Button
                      type="button"
                      className={styles.removeButton}
                      onClick={() => {
                        setError(null);
                        setSelectedMember(member);
                      }}
                      disabled={removingMemberId === member.id}
                      aria-label={`Retirar a ${member.name}`}
                    >
                      Retirar
                    </Button>
                  ) : (
                    <span className={styles.noActions}>—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pagination && pagination.totalPages > 1 && (
        <nav
          className={styles.pagination}
          aria-label="Paginación de miembros"
        >
          <Button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            Anterior
          </Button>

          <span>
            Página {pagination.page} de {pagination.totalPages}
          </span>

          <Button
            type="button"
            disabled={page >= pagination.totalPages}
            onClick={() => onPageChange(page + 1)}
          >
            Siguiente
          </Button>
        </nav>
      )}

      <ConfirmDialog
        isOpen={Boolean(selectedMember)}
        onClose={() => setSelectedMember(null)}
        onConfirm={() => void handleRemoveMember()}
        title="Retirar miembro"
        message={
          selectedMember
            ? `¿Estás seguro de que deseas retirar a ${selectedMember.name} de este workspace? El usuario perderá el acceso, pero su cuenta no será eliminada.`
            : ""
        }
        confirmText="Retirar miembro"
        cancelText="Cancelar"
        variant="danger"
        loading={removingMemberId !== null}
      />
    </>
  );
}
