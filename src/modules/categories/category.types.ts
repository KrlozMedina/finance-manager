export type CategoryType = "income" | "expense";
export type CategoryStatus = "active" | "archived";

export interface Category {
  id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  status: CategoryStatus;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
  children: Category[];
}

export interface CategoriesResponse {
  success: boolean;
  message?: string;
  data?: {
    income: Category[];
    expense: Category[];
    total: number;
  };
}