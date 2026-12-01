
"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useSession } from "next-auth/react";

import type {
  Workspace,
  WorkspaceContextValue,
} from "@/types/workspace.types";

const WorkspaceContext = createContext<WorkspaceContextValue | undefined>(
  undefined
);

interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

interface WorkspaceProviderProps {
  children: ReactNode;
}

export function WorkspaceProvider({
  children,
}: WorkspaceProviderProps) {
  const { data: session, status } = useSession();
  const userId = session?.user?.id ?? null;

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspace, setActiveWorkspace] =
    useState<Workspace | null>(null);
  const [isLoading, setIsLoading] = useState(status === "loading");
  const [error, setError] = useState<string | null>(null);

  // Identifica la operación más reciente.
  const operationId = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);

  const refreshWorkspaces = useCallback(async () => {
    if (status !== "authenticated" || !userId) {
      setWorkspaces([]);
      setActiveWorkspace(null);
      setIsLoading(false);
      setError(null);
      return;
    }

    controllerRef.current?.abort();

    const controller = new AbortController();
    controllerRef.current = controller;

    const currentOperation = ++operationId.current;

    const isCurrentOperation = () =>
      operationId.current === currentOperation;

    setIsLoading(true);
    setError(null);

    try {
      const listResponse = await fetch("/api/v1/workspaces", {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        signal: controller.signal,
      });

      const listResult: ApiResponse<Workspace[]> =
        await listResponse.json();

      if (!isCurrentOperation()) return;

      if (!listResponse.ok || !listResult.success) {
        throw new Error(
          listResult.message ?? "No fue posible consultar los workspaces."
        );
      }

      const availableWorkspaces = listResult.data ?? [];

      setWorkspaces(availableWorkspaces);

      if (availableWorkspaces.length === 0) {
        setActiveWorkspace(null);
        return;
      }

      const activeResponse = await fetch(
        "/api/v1/workspaces/active",
        {
          method: "GET",
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        }
      );

      if (!isCurrentOperation()) return;

      let active: Workspace | null = null;

      if (activeResponse.ok) {
        const activeResult: ApiResponse<Workspace> =
          await activeResponse.json();

        if (!activeResult.success) {
          throw new Error(
            activeResult.message ??
              "No fue posible consultar el workspace activo."
          );
        }

        active = activeResult.data;
      } else if (
        ![400, 403, 404].includes(activeResponse.status)
      ) {
        const activeError: Partial<ApiResponse<Workspace>> =
          await activeResponse.json().catch(() => ({}));

        throw new Error(
          activeError.message ??
            "No fue posible consultar el workspace activo."
        );
      }

      const activeIsAvailable =
        active &&
        availableWorkspaces.some(
          (workspace) => workspace.id === active?.id
        );

      if (!activeIsAvailable) {
        const firstWorkspace = availableWorkspaces[0];

        const selectResponse = await fetch(
          "/api/v1/workspaces/active",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            credentials: "include",
            signal: controller.signal,
            body: JSON.stringify({
              workspaceId: firstWorkspace.id,
            }),
          }
        );

        const selectResult: ApiResponse<Workspace> =
          await selectResponse.json();

        if (!isCurrentOperation()) return;

        if (!selectResponse.ok || !selectResult.success) {
          throw new Error(
            selectResult.message ??
              "No fue posible seleccionar el workspace."
          );
        }

        active = selectResult.data;
      }

      if (isCurrentOperation()) {
        setActiveWorkspace(active);
      }
    } catch (err) {
      if (
        controller.signal.aborted ||
        !isCurrentOperation()
      ) {
        return;
      }

      setWorkspaces([]);
      setActiveWorkspace(null);

      setError(
        err instanceof Error
          ? err.message
          : "Error al cargar los workspaces."
      );
    } finally {
      if (isCurrentOperation()) {
        setIsLoading(false);
      }

      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    }
  }, [status, userId]);

  const selectWorkspace = useCallback(
    async (workspaceId: string) => {
      if (status !== "authenticated" || !userId) {
        throw new Error("No hay una sesión autenticada.");
      }

      controllerRef.current?.abort();

      const controller = new AbortController();
      controllerRef.current = controller;

      const currentOperation = ++operationId.current;

      setError(null);

      try {
        const response = await fetch(
          "/api/v1/workspaces/active",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            credentials: "include",
            signal: controller.signal,
            body: JSON.stringify({ workspaceId }),
          }
        );

        const result: ApiResponse<Workspace> =
          await response.json();

        if (operationId.current !== currentOperation) {
          return;
        }

        if (!response.ok || !result.success) {
          throw new Error(
            result.message ??
              "No fue posible cambiar el workspace."
          );
        }

        setActiveWorkspace(result.data);
      } catch (err) {
        if (
          controller.signal.aborted ||
          operationId.current !== currentOperation
        ) {
          return;
        }

        const message =
          err instanceof Error
            ? err.message
            : "Error al cambiar el workspace.";

        setError(message);
        throw new Error(message);
      } finally {
        if (controllerRef.current === controller) {
          controllerRef.current = null;
        }
      }
    },
    [status, userId]
  );

  // Sincroniza los workspaces con la identidad autenticada.
  useEffect(() => {
    if (status === "loading") return;

    let cancelled = false;

    const synchronize = async () => {
      if (status === "unauthenticated" || !userId) {
        operationId.current += 1;
        controllerRef.current?.abort();
        controllerRef.current = null;
        return;
      }

      await Promise.resolve();

      if (!cancelled) {
        void refreshWorkspaces();
      }
    };

    void synchronize();

    return () => {
      cancelled = true;
      operationId.current += 1;
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, [status, userId, refreshWorkspaces]);

  const isAuthenticated = status === "authenticated" && Boolean(userId);

  const value: WorkspaceContextValue = {
    workspaces: isAuthenticated ? workspaces : [],
    activeWorkspace: isAuthenticated ? activeWorkspace : null,
    isLoading: status === "loading" || (isAuthenticated && isLoading),
    error: isAuthenticated ? error : null,
    selectWorkspace,
    refreshWorkspaces,
  };

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext);

  if (!context) {
    throw new Error(
      "useWorkspace debe utilizarse dentro de WorkspaceProvider."
    );
  }

  return context;
}
