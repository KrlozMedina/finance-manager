export type LoanPaymentFrequency =
  | "weekly"
  | "biweekly"
  | "monthly"
  | "quarterly";

export interface LoanAmortizationInput {
  principalMinor: number;
  interestRateEa: string;
  installmentCount: number;
  paymentFrequency: LoanPaymentFrequency;
  firstPaymentDate: Date;
}

export interface LoanScheduleItem {
  installmentNumber: number;
  dueDate: Date;
  principalMinor: number;
  interestMinor: number;
  otherChargesMinor: number;
  totalPaymentMinor: number;
  balanceAfterMinor: number;
}

const PERIODS_PER_YEAR: Record<LoanPaymentFrequency, number> = {
  weekly: 52,
  biweekly: 26,
  monthly: 12,
  quarterly: 4,
};

function assertPositiveSafeInteger(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${field} debe ser un entero seguro mayor que cero.`);
  }
}

function roundMinor(value: number): number {
  const rounded = Math.round(value);

  if (!Number.isSafeInteger(rounded) || rounded < 0) {
    throw new Error("El cálculo produjo un importe fuera del rango permitido.");
  }

  return rounded;
}

function parseEffectiveAnnualRate(rate: string): number {
  if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(rate)) {
    throw new Error("La tasa E.A. debe ser un porcentaje numérico válido.");
  }

  const percentage = Number(rate);

  if (!Number.isFinite(percentage) || percentage < 0 || percentage >= 1000) {
    throw new Error("La tasa E.A. debe estar entre 0 y 999.999... %.");
  }

  return percentage / 100;
}

function getPeriodicRate(
  effectiveAnnualRate: number,
  frequency: LoanPaymentFrequency
): number {
  const periodsPerYear = PERIODS_PER_YEAR[frequency];

  return Math.pow(1 + effectiveAnnualRate, 1 / periodsPerYear) - 1;
}

function getInstallmentDate(
  firstPaymentDate: Date,
  installmentNumber: number,
  frequency: LoanPaymentFrequency
): Date {
  const date = new Date(firstPaymentDate);

  if (Number.isNaN(date.getTime())) {
    throw new Error("La fecha de la primera cuota no es válida.");
  }

  if (frequency === "weekly" || frequency === "biweekly") {
    const days = frequency === "weekly" ? 7 : 14;
    date.setUTCDate(date.getUTCDate() + days * (installmentNumber - 1));
    return date;
  }

  const months = frequency === "monthly" ? 1 : 3;
  const originalDay = date.getUTCDate();
  const targetMonthIndex =
    date.getUTCMonth() + months * (installmentNumber - 1);

  const target = new Date(
    Date.UTC(date.getUTCFullYear(), targetMonthIndex, 1)
  );

  const lastDayOfTargetMonth = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)
  ).getUTCDate();

  target.setUTCDate(Math.min(originalDay, lastDayOfTargetMonth));
  target.setUTCHours(
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
    date.getUTCMilliseconds()
  );

  return target;
}

function validateInput(input: LoanAmortizationInput): number {
  assertPositiveSafeInteger(input.principalMinor, "El capital");
  assertPositiveSafeInteger(input.installmentCount, "El número de cuotas");

  if (!(input.firstPaymentDate instanceof Date) ||
      Number.isNaN(input.firstPaymentDate.getTime())) {
    throw new Error("La fecha de la primera cuota no es válida.");
  }

  if (!Object.hasOwn(PERIODS_PER_YEAR, input.paymentFrequency)) {
    throw new Error("La periodicidad de pago no es válida.");
  }

  const annualRate = parseEffectiveAnnualRate(input.interestRateEa);

  return getPeriodicRate(annualRate, input.paymentFrequency);
}

/**
 * Genera un cronograma con cuota periódica fija (sistema francés).
 * Los importes se expresan en unidades menores de la moneda.
 */
export function generateFrenchAmortizationSchedule(
  input: LoanAmortizationInput
): LoanScheduleItem[] {
  const periodicRate = validateInput(input);
  const principal = input.principalMinor;
  const count = input.installmentCount;

  const payment =
    periodicRate === 0
      ? principal / count
      : (principal * periodicRate) /
        (1 - Math.pow(1 + periodicRate, -count));

  const regularPaymentMinor = roundMinor(payment);
  let balance = principal;

  return Array.from({ length: count }, (_, index) => {
    const installmentNumber = index + 1;
    const interestMinor = roundMinor(balance * periodicRate);

    // La última cuota absorbe cualquier diferencia de redondeo.
    const principalMinor =
      installmentNumber === count
        ? balance
        : Math.min(
            balance,
            Math.max(0, regularPaymentMinor - interestMinor)
          );

    const totalPaymentMinor = principalMinor + interestMinor;
    balance -= principalMinor;

    return {
      installmentNumber,
      dueDate: getInstallmentDate(
        input.firstPaymentDate,
        installmentNumber,
        input.paymentFrequency
      ),
      principalMinor,
      interestMinor,
      otherChargesMinor: 0,
      totalPaymentMinor,
      balanceAfterMinor: balance,
    };
  });
}

export interface VariablePrincipalAmortizationInput
  extends LoanAmortizationInput {
  /**
   * Capital que se planea abonar en cada cuota.
   * La suma debe coincidir exactamente con el capital inicial.
   */
  principalPaymentsMinor: number[];
}

/**
 * Genera un cronograma de capital variable.
 * El usuario define el capital de cada cuota y el motor calcula
 * los intereses sobre el saldo pendiente al inicio de cada periodo.
 */
export function generateVariablePrincipalSchedule(
  input: VariablePrincipalAmortizationInput
): LoanScheduleItem[] {
  const periodicRate = validateInput(input);

  if (input.principalPaymentsMinor.length !== input.installmentCount) {
    throw new Error(
      "Debes indicar un abono a capital para cada cuota del cronograma."
    );
  }

  let totalPrincipal = 0;

  for (const amount of input.principalPaymentsMinor) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new Error(
        "Cada abono a capital debe ser un entero seguro no negativo."
      );
    }

    totalPrincipal += amount;

    if (!Number.isSafeInteger(totalPrincipal)) {
      throw new Error("La suma de los abonos supera el límite permitido.");
    }
  }

  if (totalPrincipal !== input.principalMinor) {
    throw new Error(
      "La suma de los abonos a capital debe coincidir con el capital inicial."
    );
  }

  let balance = input.principalMinor;

  return input.principalPaymentsMinor.map((requestedPrincipal, index) => {
    const installmentNumber = index + 1;

    if (requestedPrincipal > balance) {
      throw new Error(
        `El abono de la cuota ${installmentNumber} supera el capital pendiente.`
      );
    }

    const interestMinor = roundMinor(balance * periodicRate);
    const principalMinor = requestedPrincipal;
    balance -= principalMinor;

    return {
      installmentNumber,
      dueDate: getInstallmentDate(
        input.firstPaymentDate,
        installmentNumber,
        input.paymentFrequency
      ),
      principalMinor,
      interestMinor,
      otherChargesMinor: 0,
      totalPaymentMinor: principalMinor + interestMinor,
      balanceAfterMinor: balance,
    };
  });
}
