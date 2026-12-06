
export type FinancialTransactionType = "income" | "expense";
export type TransactionStatus = "pending" | "confirmed";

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
