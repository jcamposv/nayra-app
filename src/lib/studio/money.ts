// Mantener en sincronía con nayra/src/lib/money.ts.
const ZERO_DECIMAL = new Set(["CLP", "PYG", "JPY", "KRW", "VND", "ISK"]);

export function currencyCode(value: unknown): string | null {
  return typeof value === "string" && /^[a-z]{3}$/i.test(value) ? value.toUpperCase() : null;
}

export function minorUnits(currency?: string | null): number {
  return ZERO_DECIMAL.has(currencyCode(currency) ?? "") ? 0 : 2;
}

const formatters = new Map<string, Intl.NumberFormat>();

export function formatMoney(amount: number, currency: unknown, locale: string): string {
  const code = currencyCode(currency) ?? "USD";
  const digits = minorUnits(code);
  const major = amount / 10 ** digits;
  // `es` (LATAM) se escribe como en la web, «USD 1,234.50», sin depender del
  // Intl del teléfono: Hermes cambia el símbolo y el espacio según el sistema.
  if (locale === "es") {
    const [whole, fraction] = Math.abs(major).toFixed(digits).split(".");
    const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ",");
    return `${major < 0 ? "-" : ""}${code}\u00a0${grouped}${fraction ? `.${fraction}` : ""}`;
  }
  const key = `${locale}|${code}`;
  try {
    let formatter = formatters.get(key);
    if (!formatter) {
      formatter = new Intl.NumberFormat(locale, {
        style: "currency", currency: code,
        minimumFractionDigits: digits, maximumFractionDigits: digits,
      });
      formatters.set(key, formatter);
    }
    return formatter.format(major);
  } catch {
    return `${major.toFixed(digits)} ${code}`;
  }
}

// Mismo máximo que nayra/src/modules/agenda/schemas/appointment.schema.ts.
export const MAX_APPOINTMENT_AMOUNT = 1_000_000_000_000;

type AmountError = "amount" | "noDecimals" | "amountMax";
type ParsedAmount = { ok: true; cents: number | null } | { ok: false; error: AmountError };

/** Convierte el importe a unidades menores. Los grupos de miles deben ser completos. */
export function parseAmountToCents(input: string, currency: string): ParsedAmount {
  const trimmed = input.trim().replace(/\s/g, " ");
  if (trimmed === "") return { ok: true, cents: null };
  const match = /^(.*?)[.,](\d{1,2})$/.exec(trimmed);
  const integer = match ? match[1] : trimmed;
  if (!/^\d+$/.test(integer) && !/^\d{1,3}([., ])\d{3}(?:\1\d{3})*$/.test(integer)) {
    return { ok: false, error: "amount" };
  }

  const digits = minorUnits(currency);
  const decimals = match?.[2] ?? "";
  const whole = integer.replace(/[., ]/g, "");
  const scaledWhole = Number(whole) * 10 ** digits;
  if (scaledWhole > MAX_APPOINTMENT_AMOUNT) return { ok: false, error: "amountMax" };
  if (digits === 0 && /[1-9]/.test(decimals)) return { ok: false, error: "noDecimals" };
  const cents = scaledWhole + Number(decimals.padEnd(digits, "0"));
  return cents > MAX_APPOINTMENT_AMOUNT ? { ok: false, error: "amountMax" } : { ok: true, cents };
}

type AmountFields = { priceCents?: number | null; depositCents?: number | null };
type PreparedAmounts =
  | { ok: true; fields: AmountFields }
  | { ok: false; field: "price" | "deposit"; error: AmountError | "depositRange" }
  | { ok: false; field: "currency"; error: "currencyUnavailable" | "currencyChanged" };

export function prepareAppointmentAmounts({
  currency, currentCurrency, finance, mode, price, initialPrice, previousPrice, deposit,
}: {
  currency: string | null;
  currentCurrency: string | null;
  finance: boolean;
  mode: "create" | "patch" | "replace";
  price: string;
  initialPrice: string;
  previousPrice: number | null;
  deposit: string;
}): PreparedAmounts {
  if (!finance) return { ok: true, fields: {} };
  const legacyPriceAtRisk = mode === "replace" && (previousPrice !== null || price.trim() !== "");
  if (!currency || !currentCurrency) {
    return legacyPriceAtRisk
      ? { ok: false, field: "currency", error: "currencyUnavailable" }
      : { ok: true, fields: {} };
  }

  const changed = price !== initialPrice || (mode === "create" && deposit.trim() !== "");
  if (currency !== currentCurrency && (legacyPriceAtRisk || (mode !== "replace" && changed))) {
    return { ok: false, field: "currency", error: "currencyChanged" };
  }
  if (currency !== currentCurrency || (mode === "patch" && !changed)) {
    return { ok: true, fields: {} };
  }

  const priced = parseAmountToCents(price, currency);
  if (!priced.ok) return { ...priced, field: "price" };
  if (mode !== "create") return { ok: true, fields: { priceCents: priced.cents } };

  const prepaid = parseAmountToCents(deposit, currency);
  if (!prepaid.ok) return { ...prepaid, field: "deposit" };
  if (prepaid.cents !== null && (prepaid.cents <= 0 || priced.cents === null || prepaid.cents > priced.cents)) {
    return { ok: false, field: "deposit", error: "depositRange" };
  }
  return { ok: true, fields: { priceCents: priced.cents, depositCents: prepaid.cents } };
}

/** Unidades menores → texto editable con el separador del teclado si está disponible. */
export function centsToInput(
  cents: number | null, currency: string, locale?: string, keyboardSeparator?: string | null,
): string {
  if (cents === null) return "";
  const digits = minorUnits(currency);
  const factor = 10 ** digits;
  const whole = Math.trunc(cents / factor);
  const fraction = Math.abs(cents % factor);
  if (fraction === 0) return String(whole);
  let separator = ".";
  if (keyboardSeparator === "," || keyboardSeparator === ".") {
    separator = keyboardSeparator;
  } else {
    try {
      separator = new Intl.NumberFormat(locale).formatToParts(1.1).find((part) => part.type === "decimal")?.value ?? ".";
    } catch {
      // El campo admite punto aunque el motor no implemente formatToParts.
    }
  }
  return `${cents < 0 ? "-" : ""}${Math.abs(whole)}${separator}${String(fraction).padStart(digits, "0")}`;
}
