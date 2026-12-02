import i18n from "@/lib/i18n";
import { parseDateKey, type DateKey } from "@/lib/studio/tz";

/**
 * Fechas y montos en el idioma de la app. Las fechas de actividad van en la
 * zona del teléfono; las de la agenda, en la del estudio (`timeZone`).
 */

const cache = new Map<string, Intl.DateTimeFormat>();

function formatter(options: Intl.DateTimeFormatOptions, timeZone?: string): Intl.DateTimeFormat {
  const key = `${i18n.language}|${timeZone ?? ""}|${JSON.stringify(options)}`;
  let value = cache.get(key);
  if (!value) {
    value = new Intl.DateTimeFormat(i18n.language, { ...options, timeZone });
    cache.set(key, value);
  }
  return value;
}

/** «3 dic, 14:20». */
export function formatDateTime(iso: string, timeZone?: string): string {
  return formatter(
    { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" },
    timeZone,
  ).format(new Date(iso));
}

/** «3 dic 2026». */
export function formatDate(iso: string, timeZone?: string): string {
  return formatter({ day: "numeric", month: "short", year: "numeric" }, timeZone).format(
    new Date(iso),
  );
}

/** «14:20». */
export function formatTime(iso: string, timeZone?: string): string {
  return formatter({ hour: "2-digit", minute: "2-digit" }, timeZone).format(new Date(iso));
}

/** Un día de calendario, sin zona: se pinta al mediodía UTC para no saltar. */
function keyDate(key: DateKey): Date {
  const { year, month, day } = parseDateKey(key);
  return new Date(Date.UTC(year, month - 1, day, 12));
}

/** «martes, 1 de diciembre». */
export function formatDayLong(key: DateKey): string {
  return formatter({ weekday: "long", day: "numeric", month: "long" }, "UTC").format(keyDate(key));
}

/**
 * Rango de días con el mes: «30 nov – 6 dic», «Nov 30 – Dec 6». Sin el mes,
 * una semana entre dos meses («30 lun – 6 dom») era ambigua.
 */
export function formatDayRange(from: DateKey, to: DateKey): string {
  const format = formatter({ day: "numeric", month: "short" }, "UTC");
  const start = keyDate(from);
  const end = keyDate(to);
  // `formatRange` junta el mes cuando se repite («1–7 dic»). Hermes puede no
  // tenerlo: se cae a las dos fechas completas.
  if (typeof format.formatRange === "function") return format.formatRange(start, end);
  return `${format.format(start)} – ${format.format(end)}`;
}

/**
 * Una hora del día (minutos desde medianoche) en el formato del idioma:
 * «14:30» o «2:30 PM». Igual que `formatTime`, para que el formulario de la
 * cita y la lista no mezclen 24 y 12 horas.
 */
export function formatClock(minutes: number): string {
  const date = new Date(Date.UTC(2026, 0, 1, Math.floor(minutes / 60), minutes % 60));
  return formatter({ hour: "2-digit", minute: "2-digit" }, "UTC").format(date);
}

/** «diciembre de 2026». */
export function formatMonth(key: DateKey): string {
  return formatter({ month: "long", year: "numeric" }, "UTC").format(keyDate(key));
}

/** Iniciales de los días, empezando en lunes. */
export function weekdayInitials(): string[] {
  // 2026-11-30 es lunes.
  return Array.from({ length: 7 }, (_, i) =>
    formatter({ weekday: "narrow" }, "UTC").format(new Date(Date.UTC(2026, 10, 30 + i, 12))),
  );
}

export function formatMoney(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat(i18n.language, { style: "currency", currency }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}
