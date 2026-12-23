// Mantener en sincronía con nayra/src/lib/money.ts.
const ZERO_DECIMAL = new Set(["CLP", "PYG", "JPY", "KRW", "VND", "ISK"]);

export function minorUnits(currency: string): number {
  return ZERO_DECIMAL.has(currency.toUpperCase()) ? 0 : 2;
}

const formatters = new Map<string, Intl.NumberFormat>();

export function formatMoney(amount: number, currency: string, locale: string): string {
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

/**
 * Montos que teclea el fotógrafo → centavos. Acepta "1500", "1,500.50",
 * "1.500,50" y "1500,5": el último separador seguido de 1–2 dígitos es el
 * decimal; los demás son de miles. Sin imports para probarlo con `node --test`.
 */
export function parseAmountToCents(input: string, currency: string): number | null {
  const trimmed = input.trim().replace(/\s/g, "");
  if (trimmed === "") return null;
  if (!/^[\d.,]+$/.test(trimmed)) return NaN;
  const match = /^(.*?)[.,](\d{1,2})$/.exec(trimmed);
  const whole = (match ? match[1] : trimmed).replace(/[.,]/g, "");
  const digits = minorUnits(currency);
  const fraction = (match?.[2] ?? "").padEnd(digits, "0").slice(0, digits);
  if (whole === "" && !match) return NaN;
  const cents = Number(whole || "0") * 10 ** digits + Number(fraction);
  return Number.isSafeInteger(cents) ? cents : NaN;
}

/** Centavos → texto editable ("1500.50"; en es-ES "1500,50"), sin símbolo. */
export function centsToInput(cents: number | null, currency: string, locale?: string): string {
  if (cents === null) return "";
  const digits = minorUnits(currency);
  const factor = 10 ** digits;
  const whole = Math.trunc(cents / factor);
  const fraction = Math.abs(cents % factor);
  const separator = locale === "es-ES" ? "," : ".";
  return fraction === 0 ? String(whole) : `${cents < 0 ? "-" : ""}${Math.abs(whole)}${separator}${String(fraction).padStart(digits, "0")}`;
}
