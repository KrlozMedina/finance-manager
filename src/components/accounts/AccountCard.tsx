"use client";

import { formatCurrency } from "@/lib/currency/currency";
import styles from "./AccountCard.module.scss";
import Button from "@/components/ui/Button";

export type AccountType =
  | "bank" | "savings" | "cash" | "digital_wallet"
  | "credit_card" | "loan_liability" | "loan_receivable";

export interface AccountCardData {
  id: string;
  name: string;
  institution?: string | null;
  type: AccountType;
  currency: string;
  initialBalanceMinor: number;
  openingDate: string;
  visibility: "private" | "shared";
  details?: {
    last4?: string | null;
    creditLimitMinor?: number | null;
    cutoffDay?: number | null;
    paymentDay?: number | null;
  } | null;
  status: "active" | "archived";
}

interface Props {
  account: AccountCardData;
  balanceMinor: number;
  onView?: (account: AccountCardData) => void;
  onEdit?: (account: AccountCardData) => void;
  onArchive?: (account: AccountCardData) => void;
}

const TYPE_LABELS: Record<AccountType, string> = {
  bank: "Cuenta bancaria", savings: "Cuenta de ahorros", cash: "Efectivo",
  digital_wallet: "Billetera digital", credit_card: "Tarjeta de crédito",
  loan_liability: "Préstamo por pagar", loan_receivable: "Préstamo por cobrar",
};
const TYPE_ICONS: Record<AccountType, string> = {
  bank: "▤", savings: "◫", cash: "$", digital_wallet: "▣",
  credit_card: "▭", loan_liability: "↘", loan_receivable: "↗",
};
const LIABILITY_TYPES: AccountType[] = ["credit_card", "loan_liability"];

function safeFormat(amountMinor: number, currency: string): string {
  try { return formatCurrency(amountMinor, currency); }
  catch { return `${amountMinor} ${currency}`; }
}

export default function AccountCard({
  account,
  balanceMinor,
  onView,
  onEdit,
  onArchive
}: Props) {
  const isCreditCard = account.type === "credit_card";
  const isLiability = LIABILITY_TYPES.includes(account.type);
  const availableCredit = isCreditCard && typeof account.details?.creditLimitMinor === "number"
    ? Math.max(0, account.details.creditLimitMinor + balanceMinor)
    : null;

  const hasCreditBalance = isCreditCard && balanceMinor > 0;

  const balanceLabel = isCreditCard
    ? hasCreditBalance
      ? "Saldo a favor"
      : "Deuda actual"
    : account.type === "loan_liability"
      ? "Deuda pendiente"
      : account.type === "loan_receivable"
        ? "Por cobrar"
        : "Saldo actual";

  const displayedBalance = isCreditCard || isLiability
    ? Math.abs(balanceMinor)
    : balanceMinor;

  return (
    <article className={styles.card}>
      <div className={styles.top}>
        <div className={styles.identity}>
          <span className={styles.icon} aria-hidden="true">{TYPE_ICONS[account.type]}</span>
          <div className={styles.nameGroup}>
            <span className={styles.type}>{TYPE_LABELS[account.type]}</span>
            <h3>{account.name}</h3>
            {account.institution && <span className={styles.institution}>{account.institution}</span>}
          </div>
        </div>
        <span className={`${styles.visibility} ${account.visibility === "shared" ? styles.shared : styles.private}`}>
          {account.visibility === "shared" ? "Compartida" : "Privada"}
        </span>
      </div>

      <div className={styles.balance}>
        <span className={styles.balanceLabel}>
          {balanceLabel}
        </span>

        <strong
          className={
            hasCreditBalance
              ? styles.creditPositive
              : isLiability
                ? styles.liability
                : styles.asset
          }
        >
          {safeFormat(displayedBalance, account.currency)}
        </strong>
      </div>

      {isCreditCard && (
        <div className={styles.creditDetails}>
          {typeof account.details?.creditLimitMinor === "number" && (
            <div><span>Cupo total</span><strong>{safeFormat(account.details.creditLimitMinor, account.currency)}</strong></div>
          )}
          {availableCredit !== null && (
            <div><span>Cupo disponible</span><strong>{safeFormat(availableCredit, account.currency)}</strong></div>
          )}
        </div>
      )}

      {isCreditCard && (
        <div className={styles.metadata}>
          {account.details?.last4 && <span>•••• {account.details.last4}</span>}
          {account.details?.cutoffDay && <span>Corte: día {account.details.cutoffDay}</span>}
          {account.details?.paymentDay && <span>Pago: día {account.details.paymentDay}</span>}
        </div>
      )}

      <div className={styles.footer}>
        <span>{account.currency}</span>
        <span className={account.status === "active" ? styles.active : styles.archived}>
          {account.status === "active" ? "Activa" : "Archivada"}
        </span>
      </div>

      {account.status === "active" && (onView || onEdit || onArchive) && (
        <div className={styles.actions}>
          {onView && (
            <Button type="button" onClick={() => onView(account)}>
              Ver detalle
            </Button>
          )}

          {onEdit && (
            <Button type="button" onClick={() => onEdit(account)}>
              Editar
            </Button>
          )}

          {onArchive && (
            <Button
              type="button"
              className={styles.archiveButton}
              onClick={() => onArchive(account)}
            >
              Archivar
            </Button>
          )}
        </div>
      )}
    </article>
  );
}
