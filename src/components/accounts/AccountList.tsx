"use client";

import { useEffect, useMemo, useState } from "react";

import AccountCard, { type AccountCardData, type AccountType } from "@/components/accounts/AccountCard";
import AccountForm from "@/components/accounts/AccountForm";
import AccountEditForm from "@/components/accounts/AccountEditForm";
import styles from "./AccountList.module.scss";
import { useRouter } from "next/navigation";
import { useWorkspace } from "@/contexts/WorkspaceProvider";

interface AccountWithBalance extends AccountCardData { balanceMinor: number; }
interface AccountsResponse { success: boolean; message?: string; data?: AccountWithBalance[]; }

const GROUPS: { id: string; title: string; description: string; types: AccountType[] }[] = [
  { id: "banking", title: "Bancos y ahorros", description: "Cuentas bancarias y de ahorro", types: ["bank", "savings"] },
  { id: "cash", title: "Efectivo y billeteras", description: "Dinero disponible fuera de cuentas bancarias", types: ["cash", "digital_wallet"] },
  { id: "cards", title: "Tarjetas de crédito", description: "Deudas y cupos de tus tarjetas", types: ["credit_card"] },
  { id: "loans", title: "Préstamos", description: "Obligaciones y dinero por cobrar", types: ["loan_liability", "loan_receivable"] },
];

type ModalState = "create" | "edit" | null;

export default function AccountList() {
  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modal, setModal] = useState<ModalState>(null);
  const [selectedAccount, setSelectedAccount] = useState<AccountWithBalance | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [archivingId, setArchivingId] = useState<string | null>(null);

  const router = useRouter();
  const { activeWorkspace, isLoading: isWorkspaceLoading } = useWorkspace();
  const workspaceId = activeWorkspace?.id;

  useEffect(() => {
    if (isWorkspaceLoading || !workspaceId) return;

    const controller = new AbortController();

    void fetch("/api/v1/accounts/summary", {
      method: "GET",
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const result: AccountsResponse = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.message || "No fue posible consultar las cuentas."
          );
        }

        setAccounts(result.data ?? []);
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") return;

        setError(
          err instanceof Error
            ? err.message
            : "Ocurrió un error inesperado."
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [reloadKey, workspaceId, isWorkspaceLoading]);

  const groupedAccounts = useMemo(() => GROUPS.map((group) => ({
    ...group,
    accounts: accounts.filter((account) => group.types.includes(account.type)),
  })).filter((group) => group.accounts.length > 0), [accounts]);

  const refreshAccounts = () => setReloadKey((current) => current + 1);
  const handleCreated = () => { setModal(null); refreshAccounts(); };
  const handleUpdated = () => { setModal(null); setSelectedAccount(null); refreshAccounts(); };

  async function handleArchive(account: AccountWithBalance) {
    const confirmed = window.confirm(
      `¿Archivar la cuenta "${account.name}"? No se eliminará su historial ni sus movimientos.`
    );
    if (!confirmed) return;

    try {
      setArchivingId(account.id);
      setError("");
      const response = await fetch(`/api/v1/accounts/${account.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || "No se pudo archivar la cuenta.");
      refreshAccounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ocurrió un error al archivar la cuenta.");
    } finally {
      setArchivingId(null);
    }
  }

  if (isWorkspaceLoading) {
    return (
      <section className={styles.container}>
        <div className={styles.state} role="status">Cargando workspace...</div>
      </section>
    );
  }

  if (!workspaceId) {
    return (
      <section className={styles.container}>
        <div className={styles.state}>No hay un workspace activo.</div>
      </section>
    );
  }

  return (
    <section className={styles.container}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Finanzas</p>
          <h1>Mis cuentas</h1>
          <p className={styles.subtitle}>Consulta tus saldos y administra tus productos financieros.</p>
        </div>
        <button type="button" className={styles.createButton} onClick={() => setModal("create")}>
          <span aria-hidden="true">＋</span> Nueva cuenta
        </button>
      </header>

      {error && (
        <div className={styles.error} role="alert">
          <p>{error}</p>
          <button type="button" onClick={refreshAccounts}>Reintentar</button>
        </div>
      )}

      {loading ? (
        <div className={styles.state} role="status">Cargando cuentas...</div>
      ) : !error && accounts.length === 0 ? (
        <div className={styles.empty}>
          <span className={styles.emptyIcon} aria-hidden="true">▤</span>
          <h2>Aún no tienes cuentas</h2>
          <p>Registra tu primera cuenta para empezar a organizar tus finanzas.</p>
          <button type="button" className={styles.createButton} onClick={() => setModal("create")}>Crear primera cuenta</button>
        </div>
      ) : (
        <div className={styles.groups}>
          {groupedAccounts.map((group) => (
            <section className={styles.group} key={group.id}>
              <div className={styles.groupHeader}>
                <div><h2>{group.title}</h2><p>{group.description}</p></div>
                <span className={styles.count}>{group.accounts.length} {group.accounts.length === 1 ? "cuenta" : "cuentas"}</span>
              </div>
              <div className={styles.grid}>
                {group.accounts.map((account) => (
                  <AccountCard
                    key={account.id}
                    account={account}
                    balanceMinor={account.balanceMinor}
                    onView={(account) => router.push(`/accounts/${account.id}`)}
                    onEdit={() => {
                      setSelectedAccount(account);
                      setModal("edit");
                    }}
                    onArchive={() => void handleArchive(account)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {modal && (
        <div className={styles.modalBackdrop} role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) { setModal(null); setSelectedAccount(null); }
        }}>
          <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="account-modal-title">
            <div className={styles.modalHeader}>
              <h2 id="account-modal-title">{modal === "create" ? "Nueva cuenta" : "Editar cuenta"}</h2>
              <button type="button" className={styles.closeButton} aria-label="Cerrar formulario" onClick={() => { setModal(null); setSelectedAccount(null); }}>×</button>
            </div>
            {modal === "create" ? (
              <AccountForm onClose={() => setModal(null)} onSuccess={handleCreated} />
            ) : selectedAccount ? (
              <AccountEditForm account={selectedAccount} onClose={() => { setModal(null); setSelectedAccount(null); }} onSuccess={handleUpdated} />
            ) : null}
          </div>
        </div>
      )}
      {archivingId && <span className={styles.srOnly} role="status">Archivando cuenta...</span>}
    </section>
  );
}
