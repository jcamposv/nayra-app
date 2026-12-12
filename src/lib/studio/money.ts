/**
 * Montos que teclea el fotógrafo → centavos. Acepta "1500", "1,500.50",
 * "1.500,50" y "1500,5": el último separador seguido de 1–2 dígitos es el
 * decimal; los demás son de miles. Sin imports para probarlo con `node --test`.
 */
export function parseAmountToCents(input: string): number | null {
  const trimmed = input.trim().replace(/\s/g, "");
  if (trimmed === "") return null;
  if (!/^[\d.,]+$/.test(trimmed)) return NaN;
  const match = /^(.*?)[.,](\d{1,2})$/.exec(trimmed);
  const whole = (match ? match[1] : trimmed).replace(/[.,]/g, "");
  const fraction = match ? match[2].padEnd(2, "0") : "00";
  if (whole === "" && !match) return NaN;
  const cents = Number(whole || "0") * 100 + Number(fraction);
  return Number.isSafeInteger(cents) ? cents : NaN;
}

/** Centavos → texto editable ("1500.50"; en es-ES "1500,50"), sin símbolo. */
export function centsToInput(cents: number | null, locale?: string): string {
  if (cents === null) return "";
  const whole = Math.floor(cents / 100);
  const fraction = cents % 100;
  const separator = locale === "es-ES" ? "," : ".";
  return fraction === 0 ? String(whole) : `${whole}${separator}${String(fraction).padStart(2, "0")}`;
}
