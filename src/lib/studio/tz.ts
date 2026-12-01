/**
 * Fechas de la agenda en la zona del estudio, no en la del teléfono: un
 * fotógrafo de Ciudad de México que viaja a Lima sigue viendo sus citas a la
 * hora en que las pactó.
 *
 * Solo `Intl` (Hermes lo trae con zonas horarias): nada de librerías de
 * fechas para cuatro cuentas. Sin imports para poder probarlo con `node --test`.
 */

/** Día de calendario `YYYY-MM-DD`, sin zona. */
export type DateKey = string;

export type AgendaView = "day" | "week" | "month";

const formatters = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

export type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const out: Record<string, number> = {};
  for (const part of partsFormatter(timeZone).formatToParts(date)) {
    if (part.type !== "literal") out[part.type] = Number(part.value);
  }
  return {
    year: out.year,
    month: out.month,
    day: out.day,
    // Algún motor devuelve "24" a medianoche aun con h23.
    hour: out.hour % 24,
    minute: out.minute,
    second: out.second,
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

export function toDateKey(year: number, month: number, day: number): DateKey {
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function parseDateKey(key: DateKey): { year: number; month: number; day: number } {
  const [year, month, day] = key.split("-").map(Number);
  return { year, month, day };
}

export function isDateKey(value: unknown): value is DateKey {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** El día de calendario que es `date` en la zona del estudio. */
export function dateKeyInZone(date: Date, timeZone: string): DateKey {
  const p = zonedParts(date, timeZone);
  return toDateKey(p.year, p.month, p.day);
}

/** Minutos desde la medianoche local de la zona. */
export function minutesInZone(date: Date, timeZone: string): number {
  const p = zonedParts(date, timeZone);
  return p.hour * 60 + p.minute;
}

/** Cuánto va la zona por delante de UTC en ese instante, en ms. */
export function zoneOffsetMs(date: Date, timeZone: string): number {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * El instante en que en la zona son `minutes` minutos del día `key`. Dos
 * pasadas por el cambio de horario: la segunda corrige si la primera cayó al
 * otro lado del salto.
 */
export function zonedTimeToUtc(key: DateKey, minutes: number, timeZone: string): Date {
  const { year, month, day } = parseDateKey(key);
  const wall = Date.UTC(year, month - 1, day, 0, minutes);
  const first = zoneOffsetMs(new Date(wall), timeZone);
  let instant = wall - first;
  const second = zoneOffsetMs(new Date(instant), timeZone);
  if (second !== first) instant = wall - second;
  return new Date(instant);
}

export function addDays(key: DateKey, days: number): DateKey {
  const { year, month, day } = parseDateKey(key);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return toDateKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function addMonths(key: DateKey, months: number): DateKey {
  const { year, month, day } = parseDateKey(key);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return toDateKey(
    target.getUTCFullYear(),
    target.getUTCMonth() + 1,
    Math.min(day, lastDay),
  );
}

/** 0 = domingo … 6 = sábado. */
export function weekdayOf(key: DateKey): number {
  const { year, month, day } = parseDateKey(key);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** La semana empieza en lunes, como se usa en LATAM y Brasil. */
export function startOfWeek(key: DateKey): DateKey {
  return addDays(key, -((weekdayOf(key) + 6) % 7));
}

export function startOfMonth(key: DateKey): DateKey {
  const { year, month } = parseDateKey(key);
  return toDateKey(year, month, 1);
}

/** Seis semanas completas desde el lunes de la semana del día 1. */
export function monthGrid(key: DateKey): DateKey[] {
  const first = startOfWeek(startOfMonth(key));
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}

/** Los días que pinta cada vista. */
export function daysForView(view: AgendaView, key: DateKey): DateKey[] {
  if (view === "day") return [key];
  if (view === "week") {
    const start = startOfWeek(key);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }
  return monthGrid(key);
}

/**
 * `[from, to]` para `GET /appointments`: desde la medianoche del primer día
 * hasta el último milisegundo del último, en la zona del estudio. Como mucho
 * 42 días, lejos del tope de 93 del servidor.
 */
export function rangeForDays(days: DateKey[], timeZone: string): { from: string; to: string } {
  const from = zonedTimeToUtc(days[0], 0, timeZone);
  const end = zonedTimeToUtc(addDays(days[days.length - 1], 1), 0, timeZone);
  return {
    from: from.toISOString(),
    to: new Date(end.getTime() - 1).toISOString(),
  };
}

/** `570` → `"09:30"`. */
export function formatMinutes(minutes: number): string {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** `"09:30"` → `570`; `null` si no es una hora válida. */
export function parseHHMM(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}
