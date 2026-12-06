export interface CurrencyOption {
  code: string;
  name: string;
  symbol: string;
}

export const CURRENCIES: CurrencyOption[] = [
  { code: "COP", name: "Peso colombiano", symbol: "$" },
  { code: "USD", name: "Dólar estadounidense", symbol: "$" },
  { code: "EUR", name: "Euro", symbol: "€" },
  { code: "MXN", name: "Peso mexicano", symbol: "$" },
  { code: "BRL", name: "Real brasileño", symbol: "R$" },
  { code: "PEN", name: "Sol peruano", symbol: "S/" },
  { code: "CLP", name: "Peso chileno", symbol: "$" },
  { code: "ARS", name: "Peso argentino", symbol: "$" },
  { code: "GBP", name: "Libra esterlina", symbol: "£" },
  { code: "CAD", name: "Dólar canadiense", symbol: "$" },
  { code: "AUD", name: "Dólar australiano", symbol: "$" },
  { code: "JPY", name: "Yen japonés", symbol: "¥" },
  { code: "CHF", name: "Franco suizo", symbol: "CHF" },
];

export function isSupportedCurrency(currency: string): boolean {
  return CURRENCIES.some(
    (item) => item.code === currency.toUpperCase()
  );
}

const CURRENCY_EXPONENTS: Record<string, number> = {
  BIF: 0,
  CLP: 0,
  COP: 2,
  DJF: 0,
  GNF: 0,
  ISK: 0,
  JPY: 0,
  KRW: 0,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
};

export function getCurrencyExponent(currency: string): number {
  const normalized = currency.toUpperCase();

  if (!/^[A-Z]{3}$/.test(normalized)) {
    throw new Error("Código de moneda no válido.");
  }

  return CURRENCY_EXPONENTS[normalized] ?? 2;
}

export function getCurrencyFactor(currency: string): bigint {
  return 10n ** BigInt(getCurrencyExponent(currency));
}

export function toMinorUnits(
  amount: string,
  currency: string
): number {
  const normalized = amount.trim().replace(",", ".");

  if (!/^\d+(\.\d+)?$/.test(normalized)) {
    throw new Error("El importe debe ser un número decimal válido.");
  }

  const exponent = getCurrencyExponent(currency);
  const [integerPart, decimalPart = ""] = normalized.split(".");

  if (decimalPart.length > exponent) {
    throw new Error(
      `La moneda ${currency} admite máximo ${exponent} decimales.`
    );
  }

  const factor = getCurrencyFactor(currency);
  const decimals = decimalPart.padEnd(exponent, "0");

  const minorUnits =
    BigInt(integerPart) * factor +
    BigInt(decimals || "0");

  if (minorUnits > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("El importe supera el límite permitido.");
  }

  return Number(minorUnits);
}

export function fromMinorUnits(
  amountMinor: number,
  currency: string
): string {
  if (!Number.isSafeInteger(amountMinor)) {
    throw new Error("El importe debe ser un entero seguro.");
  }

  const exponent = getCurrencyExponent(currency);
  const factor = getCurrencyFactor(currency);
  const amount = BigInt(amountMinor);

  const isNegative = amount < 0n;
  const absoluteAmount = isNegative ? -amount : amount;

  const integerPart = absoluteAmount / factor;

  if (exponent === 0) {
    return `${isNegative ? "-" : ""}${integerPart}`;
  }

  const decimalPart = (absoluteAmount % factor)
    .toString()
    .padStart(exponent, "0");

  return `${isNegative ? "-" : ""}${integerPart}.${decimalPart}`;
}

export function formatCurrency(
  amountMinor: number,
  currency: string,
  locale = "es-CO"
): string {
  const exponent = getCurrencyExponent(currency);
  const amount = Number(fromMinorUnits(amountMinor, currency));

  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: 0,
    maximumFractionDigits: exponent,
  }).format(amount);
}

export function convertMinorUnits(
  amountMinor: number,
  fromCurrency: string,
  toCurrency: string,
  rate: string
): number {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error("El importe de origen no es válido.");
  }

  if (!/^\d+(\.\d+)?$/.test(rate)) {
    throw new Error("La tasa de cambio no es válida.");
  }

  const exchangeRate = Number(rate);

  if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
    throw new Error("La tasa de cambio debe ser mayor que cero.");
  }

  const precision = 12;
  const rateScaled = BigInt(
    Math.round(exchangeRate * 10 ** precision)
  );

  const numerator =
    BigInt(amountMinor) *
    rateScaled *
    getCurrencyFactor(toCurrency);

  const denominator =
    getCurrencyFactor(fromCurrency) *
    10n ** BigInt(precision);

  // Redondeo al entero más cercano.
  const converted =
    (numerator + denominator / 2n) / denominator;

  if (converted > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("El importe convertido supera el límite permitido.");
  }

  return Number(converted);
}
