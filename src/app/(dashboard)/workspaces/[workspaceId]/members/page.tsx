
"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";

import LoadingState from "@/components/shared/LoadingState";
import EmptyState from "@/components/shared/EmptyState";
import ErrorState from "@/components/shared/ErrorState";

import InvitationForm from "@/components/workspaces/InvitationForm";
import InvitationList from "@/components/workspaces/InvitationList";
import MembersList, {
  type WorkspaceMember,
} from "@/components/workspaces/MembersList";

import styles from "./members.module.scss";
import { useSession } from "next-auth/react";

type WorkspaceRole = "OWNER" | "ADMIN" | "EDITOR" | "VIEWER";

interface WorkspaceDetails {
  id: string;
  name: string;
  type: "personal" | "shared";
  defaultCurrency: string;
  settings: {
    timezone?: string;
    allowMemberInvites: boolean;
  };
  role: WorkspaceRole;
}

interface MembersResponse {
  data: WorkspaceMember[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

export default function WorkspaceMembersPage() {
  const params = useParams<{ workspaceId: string }>();
  const workspaceId = params.workspaceId;

  const [workspace, setWorkspace] =
    useState<WorkspaceDetails | null>(null);

  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [page, setPage] = useState(1);

  const [pagination, setPagination] =
    useState<MembersResponse["pagination"] | null>(null);

  const [invitationRefreshKey, setInvitationRefreshKey] = useState(0);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const { data: session } = useSession();
  const currentUserId = session?.user?.id ?? "";

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      try {
        setIsLoading(true);
        setError(null);

        const workspaceResponse = await fetch(
          `/api/v1/workspaces/${workspaceId}`,
          {
            method: "GET",
            credentials: "include",
            cache: "no-store",
            signal,
          },
        );

        const workspaceResult: ApiResponse<WorkspaceDetails> =
          await workspaceResponse.json();

        if (!workspaceResponse.ok || !workspaceResult.success) {
          throw new Error(
            workspaceResult.message ||
              "No fue posible cargar el workspace.",
          );
        }

        const workspaceData = workspaceResult.data;

        setWorkspace(workspaceData);

        if (workspaceData.type !== "shared") {
          setMembers([]);
          setPagination(null);
          return;
        }

        const membersResponse = await fetch(
          `/api/v1/workspaces/${workspaceId}/members?page=${page}&limit=20`,
          {
            method: "GET",
            credentials: "include",
            cache: "no-store",
            signal,
          },
        );

        const membersResult: MembersResponse & {
          success?: boolean;
          message?: string;
        } = await membersResponse.json();

        if (!membersResponse.ok || membersResult.success === false) {
          throw new Error(
            membersResult.message ||
              "No fue posible cargar los miembros.",
          );
        }

        setMembers(membersResult.data ?? []);
        setPagination(membersResult.pagination ?? null);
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
    [workspaceId, page],
  );

  useEffect(() => {
    const controller = new AbortController();

    const synchronize = async () => {
      await Promise.resolve();

      if (!controller.signal.aborted) {
        void loadData(controller.signal);
      }
    };

    void synchronize();

    return () => controller.abort();
  }, [loadData]);

  if (isLoading) {
    return <LoadingState />;
  }

  if (error) {
    return (
      <ErrorState
        title="Error al cargar el workspace"
        message={error}
        onRetry={() => void loadData()}
      />
    );
  }

  if (!workspace) {
    return (
      <ErrorState
        title="Workspace no disponible"
        message="No fue posible obtener la información del workspace."
        onRetry={() => void loadData()}
      />
    );
  }

  return (
    <section className={styles.container}>
      <header className={styles.header}>
        <h1>Miembros del workspace</h1>
        <p>
          Consulta y administra los usuarios que forman parte de este
          espacio de trabajo.
        </p>
      </header>

      {workspace.type === "shared" ? (
        <>
          <nav
            className={styles.navigation}
            aria-label="Secciones del workspace"
          >
            <Link
              href={`/workspaces/${workspaceId}`}
              className={styles.navigationLink}
            >
              General
            </Link>

            <Link
              href={`/workspaces/${workspaceId}/members`}
              className={`${styles.navigationLink} ${styles.navigationLinkActive}`}
              aria-current="page"
            >
              Miembros
            </Link>
          </nav>

          <InvitationForm
            workspaceId={workspaceId}
            userRole={workspace.role}
            allowMemberInvites={
              workspace.settings.allowMemberInvites
            }
            onInvitationCreated={() => {
              setInvitationRefreshKey((current) => current + 1);
            }}
          />

          <section>
            <header className={styles.header}>
              <h2>Miembros activos</h2>
              <p>
                Usuarios que forman parte de este workspace.
              </p>
            </header>

            {members.length === 0 ? (
              <EmptyState
                title="No hay miembros"
                description="Este workspace todavía no tiene miembros registrados."
              />
            ) : (
              <MembersList
                members={members}
                pagination={pagination}
                page={page}
                userRole={workspace.role}
                currentUserId={currentUserId}
                workspaceId={workspaceId}
                onPageChange={setPage}
                onRefresh={() => void loadData()}
              />
            )}
          </section>
        </>
      ) : (
        <EmptyState
          title="Workspace personal"
          description="La gestión de miembros y las invitaciones están disponibles únicamente en workspaces compartidos."
        />
      )}

      {(workspace.role === "OWNER" ||
        workspace.role === "ADMIN") && (
        <InvitationList
          key={invitationRefreshKey}
          workspaceId={workspaceId}
          canManageInvitations
        />
      )}
    </section>
  );
}
