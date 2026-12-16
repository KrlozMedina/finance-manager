/**
 * Tipos compartidos para la creación y administración de transacciones.
 */

export type FinancialTransactionType = "income" | "expense";

export type LoanTransactionType =
  | "loan_disbursement"
  | "loan_repayment"
  | "debt_payment";

export type TransactionType =
  | FinancialTransactionType
  | "transfer"
  | "reversal"
  | LoanTransactionType
  | "adjustment"
  | "card_purchase"
  | "card_interest"
  | "card_payment"
  | "card_refund";

export type TransactionStatus = "pending" | "confirmed" | "cancelled";

export interface CreateTransferTransactionInput {
  workspaceId: string;
  userId: string;
  sourceAccountId: string;
  destinationAccountId: string;
  description: string;
  amountMinor: number;
  destinationAmountMinor: number;
  date?: Date;
  fee?: {
    amountMinor: number;
    categoryId: string;
  } | null;
  notes?: string | null;
  status?: TransactionStatus;
  idempotencyKey?: string;
}

export interface CreateFinancialTransactionInput {
  workspaceId: string;
  userId: string;
  accountId: string;
  type: FinancialTransactionType;
  description: string;
  amountMinor: number;
  currency: string;
  date?: Date;
  categoryId?: string | null;
  splits?: {
    categoryId: string;
    amountMinor: number;
  }[];
  notes?: string | null;
  status?: TransactionStatus;
  idempotencyKey?: string;
}

/**
 * Movimiento asociado a un préstamo.
 *
 * loan_disbursement: accountId identifica la cuenta que recibe el desembolso.
 * loan_repayment / debt_payment: accountId identifica la cuenta desde la que
 * se realiza el pago.
 *
 * La contabilización y las reglas específicas se validan en el servicio.
 */
export interface CreateLoanTransactionInput {
  workspaceId: string;
  userId: string;
  loanId: string;
  accountId: string;
  type: LoanTransactionType;
  description: string;
  amountMinor: number;
  currency: string;
  date?: Date;
  notes?: string | null;
  status?: TransactionStatus;
  idempotencyKey?: string;
}

export interface ConfirmFinancialTransactionInput {
  workspaceId: string;
  userId: string;
  transactionId: string;
}

export interface CancelFinancialTransactionInput {
  workspaceId: string;
  userId: string;
  transactionId: string;
}

export interface DeleteFinancialTransactionInput {
  workspaceId: string;
  userId: string;
  transactionId: string;
}

export interface UpdateFinancialTransactionInput {
  workspaceId: string;
  userId: string;
  transactionId: string;
  accountId?: string;
  destinationAccountId?: string;
  description?: string;
  amountMinor?: number;
  destinationAmountMinor?: number;
  currency?: string;
  date?: Date;
  categoryId?: string | null;
  splits?: {
    categoryId: string;
    amountMinor: number;
  }[];
  fee?: {
    amountMinor: number;
    categoryId: string;
  } | null;
  notes?: string | null;
}

export interface ServiceErrorOptions {
  status: number;
}

export interface CreateCardPaymentInput {
  workspaceId: string;
  userId: string;
  paymentAccountId: string;
  creditCardAccountId: string;
  description: string;
  amountMinor: number;
  date?: Date;
  notes?: string | null;
  status?: TransactionStatus;
  idempotencyKey?: string;
}

export interface CreateCardRefundInput {
  workspaceId: string;
  userId: string;
  originalTransactionId: string;
  description: string;
  amountMinor?: number;
  date?: Date;
  categoryId?: string | null;
  splits?: {
    categoryId: string;
    amountMinor: number;
  }[];
  notes?: string | null;
  idempotencyKey?: string;
}

export type CardChargeType = "card_purchase" | "card_interest";

export interface CreateCardChargeInput {
  workspaceId: string;
  userId: string;
  accountId: string;
  type: CardChargeType;
  description: string;
  amountMinor: number;
  currency: string;
  date?: Date;
  categoryId?: string | null;
  splits?: {
    categoryId: string;
    amountMinor: number;
  }[];
  notes?: string | null;
  status?: TransactionStatus;
  idempotencyKey?: string;
}


export interface ReverseFinancialTransactionInput {
  workspaceId: string;
  userId: string;
  transactionId: string;
  reason: string;
  idempotencyKey: string;
}
