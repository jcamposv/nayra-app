import { StudioApiError } from "../../api/studio-transport.ts";
import { dateKeyInZone } from "./tz.ts";

type TodayItem = {
  id: string;
  title: string;
  clientName: string | null;
  whatsappUrl: string | null;
};

export type TodayAction = TodayItem & (
  | { kind: "expiring"; expiresAt: string }
  | { kind: "missingFinals" | "unopened"; expiresAt: string | null }
  | { kind: "balance"; startsAt: string; dueCents: number; currency: string }
  | { kind: "conversation"; lastInboundAt: string }
);

type TodayResponse = {
  actions: (TodayAction | { kind: string })[];
  unavailable: string[];
};

type TodayData = { actions: TodayAction[]; incomplete: boolean };

export type TodayState =
  | { kind: "hidden" }
  | { kind: "failed" }
  | { kind: "ready"; data: TodayData };

function isKnownAction(action: TodayResponse["actions"][number]): action is TodayAction {
  return (
    action.kind === "expiring" ||
    action.kind === "missingFinals" ||
    action.kind === "balance" ||
    action.kind === "conversation" ||
    action.kind === "unopened"
  );
}

export async function loadToday(request: () => Promise<TodayResponse>): Promise<TodayState> {
  try {
    const response = await request();
    const actions = response.actions.filter(isKnownAction).slice(0, 5);
    // Basta saber que alguna fuente falló, aunque el servidor agregue fuentes.
    const incomplete = response.unavailable.length > 0;
    return actions.length || incomplete
      ? { kind: "ready", data: { actions, incomplete } }
      : { kind: "hidden" };
  } catch (error) {
    if (error instanceof StudioApiError &&
        (error.status === 404 || (error.status === 403 && error.code === "plan_required"))) {
      return { kind: "hidden" };
    }
    return { kind: "failed" };
  }
}

export function todayDestination(action: TodayAction, timeZone: string) {
  if (action.kind === "balance") {
    const month = dateKeyInZone(new Date(action.startsAt), timeZone).slice(0, 7);
    return { web: true, path: `/finance?m=${month}` } as const;
  }
  if (action.kind === "conversation") {
    return { web: true, path: `/assistant?conversation=${encodeURIComponent(action.id)}` } as const;
  }
  return { web: false, path: `/studio/gallery/${encodeURIComponent(action.id)}` } as const;
}

export function todayWhatsAppLink(value: string | null) {
  if (!value?.startsWith("https://wa.me/")) return null;
  try {
    const url = new URL(value);
    if (url.origin !== "https://wa.me" || !/^\/\d*\/?$/.test(url.pathname)) return null;
    const phone = url.pathname.replaceAll("/", "");
    const text = encodeURIComponent(url.searchParams.get("text") ?? "");
    return {
      web: url.href,
      native: `whatsapp://send?phone=${phone}&text=${text}`,
    };
  } catch {
    return null;
  }
}

const moneyFormatters = new Map<string, Intl.NumberFormat>();

/** El contrato de Hoy usa la unidad menor de cada moneda. */
export function formatTodayBalance(amount: number, currency: string, locale: string): string {
  const key = `${locale}|${currency}`;
  let format = moneyFormatters.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, { style: "currency", currency });
    moneyFormatters.set(key, format);
  }
  const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
  return format.format(amount / 10 ** digits);
}
