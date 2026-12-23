// Mantener en sincronía con nayra/src/lib/money.ts.
const ZERO_DECIMAL = new Set(["CLP", "PYG", "JPY", "KRW", "VND", "ISK"]);

export function currencyCode(value: unknown): string {
  return typeof value === "string" && /^[a-z]{3}$/i.test(value) ? value.toUpperCase() : "USD";
}

export function minorUnits(currency?: string | null): number {
  return ZERO_DECIMAL.has(currencyCode(currency)) ? 0 : 2;
}

const formatters = new Map<string, Intl.NumberFormat>();

export function formatMoney(amount: number, currency: string, locale: string): string {
  currency = currencyCode(currency);
  const digits = minorUnits(currency);
  const major = amount / 10 ** digits;
  const key = `${locale}|${currency}`;
  try {
    let formatter = formatters.get(key);
    if (!formatter) {
      formatter = new Intl.NumberFormat(locale, {
        style: "currency", currency,
        minimumFractionDigits: digits, maximumFractionDigits: digits,
      });
      formatters.set(key, formatter);
    }
    return formatter.format(major);
  } catch {
    return `${major.toFixed(digits)} ${currency}`;
  }
}

/** Convierte el importe a unidades menores. Los grupos de miles deben ser completos. */
export function parseAmountToCents(input: string, currency: string): number | null | "noDecimals" {
  const trimmed = input.trim().replace(/[\s]/g, " ");
  if (trimmed === "") return null;
  const match = /^(.*?)[.,](\d{1,2})$/.exec(trimmed);
  const integer = match ? match[1] : trimmed;
  if (!/^\d+$/.test(integer) && !/^\d{1,3}([., ])\d{3}(?:\1\d{3})*$/.test(integer)) return NaN;

  const digits = minorUnits(currency);
  const decimals = match?.[2] ?? "";
  if (digits === 0 && /[1-9]/.test(decimals)) return "noDecimals";
  const whole = integer.replace(/[., ]/g, "");
  const cents = Number(whole) * 10 ** digits + Number(decimals.padEnd(digits, "0"));
  return Number.isSafeInteger(cents) ? cents : NaN;
}

// Mismo máximo que nayra/src/modules/agenda/schemas/appointment.schema.ts.
export const MAX_APPOINTMENT_AMOUNT = 1_000_000_000_000;

export function validateAppointmentAmounts(price: string, deposit: string, currency: string) {
  function validate(input: string) {
    const value = parseAmountToCents(input, currency);
    if (value === "noDecimals") return { value: null, error: "noDecimals" } as const;
    if (Number.isNaN(value)) return { value: null, error: "amount" } as const;
    if (value !== null && value > MAX_APPOINTMENT_AMOUNT) return { value: null, error: "amountMax" } as const;
    return { value, error: null };
  }

  const priced = validate(price);
  const prepaid = validate(deposit);
  const depositError = prepaid.error ?? (
    prepaid.value !== null && (prepaid.value <= 0 || priced.value === null || prepaid.value > priced.value)
      ? "depositRange" : null
  );
  return { priceCents: priced.value, depositCents: prepaid.value, priceError: priced.error, depositError };
}

/** Unidades menores → texto editable en el idioma del campo, sin símbolo ni miles. */
export function centsToInput(cents: number | null, currency: string, locale?: string): string {
  if (cents === null) return "";
  const digits = minorUnits(currency);
  const factor = 10 ** digits;
  const whole = Math.trunc(cents / factor);
  const fraction = Math.abs(cents % factor);
  if (fraction === 0) return String(whole);
  const separator = new Intl.NumberFormat(locale).formatToParts(1.1).find((part) => part.type === "decimal")?.value ?? ".";
  return `${cents < 0 ? "-" : ""}${Math.abs(whole)}${separator}${String(fraction).padStart(digits, "0")}`;
}
