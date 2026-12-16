export type LoanPaymentErrorCode =
  | "VALIDATION_ERROR"
  | "LOAN_NOT_FOUND"
  | "ACCOUNT_NOT_FOUND"
  | "SCHEDULE_NOT_FOUND"
  | "PAYMENT_CONFLICT"
  | "IDEMPOTENCY_CONFLICT";

export class LoanPaymentServiceError extends Error {
  constructor(
    message: string,
    public readonly code: LoanPaymentErrorCode,
    public readonly statusCode: 400 | 404 | 409
  ) {
    super(message);
    this.name = "LoanPaymentServiceError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
