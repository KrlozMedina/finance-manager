
import type { ServiceErrorOptions } from "./transaction.types";

export class TransactionServiceError extends Error {
  status: number;

  constructor(message: string, options: ServiceErrorOptions) {
    super(message);
    this.name = "TransactionServiceError";
    this.status = options.status;
  }
}

export function fail(message: string, status = 400): never {
  throw new TransactionServiceError(message, { status });
}
