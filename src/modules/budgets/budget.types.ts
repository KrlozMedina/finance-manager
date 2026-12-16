
export type BudgetStatus = "active" | "archived";

export type BudgetCategoryType = "income" | "expense";

export type BudgetSource = "manual" | "loan_schedule";

export interface CreateBudgetInput {
  workspaceId: string;
  userId: string;
  categoryId: string;
  period: string;
  amountMinor: number;
  currency: string;
}

export interface UpdateBudgetInput {
  workspaceId: string;
  budgetId: string;
  amountMinor?: number;
  status?: BudgetStatus;
}

export interface BudgetExecution {
  budgetId: string;
  categoryId: string;
  categoryType: BudgetCategoryType;
  period: string;
  amountMinor: number;
  source: BudgetSource;
  executedMinor: number;
  scheduledMinor: number;
  remainingMinor: number;
  percentage: number;
  currency: string;
  status: BudgetStatus;
}
