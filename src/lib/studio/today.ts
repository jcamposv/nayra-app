import { StudioApiError } from "../../api/studio-transport.ts";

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

export type TodayState =
  | { kind: "hidden" }
  | { kind: "failed" }
  | { kind: "ready"; outdated?: true; data: { actions: TodayAction[]; incomplete: boolean } };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isText = (value: unknown): value is string => typeof value === "string" && !!value.trim();
const isDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));

function isKnownAction(action: unknown): action is TodayAction {
  if (!isObject(action) || typeof action.id !== "string" ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(action.id) ||
      !isText(action.title) || !(action.clientName == null || isText(action.clientName)) ||
      !(action.whatsappUrl == null || typeof action.whatsappUrl === "string")) return false;

  switch (action.kind) {
    case "expiring": return isDate(action.expiresAt);
    case "missingFinals":
    case "unopened": return action.expiresAt === null || isDate(action.expiresAt);
    case "conversation": return isDate(action.lastInboundAt);
    case "balance":
      return isDate(action.startsAt) && typeof action.dueCents === "number" &&
        Number.isSafeInteger(action.dueCents) && action.dueCents > 0 &&
        typeof action.currency === "string" && /^[A-Z]{3}$/.test(action.currency);
    default: return false;
  }
}

export async function loadToday(request: () => Promise<unknown>): Promise<TodayState> {
  try {
    const response = await request();
    if (!isObject(response)) return { kind: "failed" };
    const actions = Array.isArray(response.actions) ? response.actions.filter(isKnownAction).slice(0, 5).map((action) => ({
      ...action, clientName: action.clientName ?? null, whatsappUrl: action.whatsappUrl ?? null,
    })) : [];
    const incomplete = Array.isArray(response.unavailable) && response.unavailable.length > 0;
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

export function todayDestination(action: TodayAction) {
  switch (action.kind) {
    case "balance":
      return { pathname: "/studio/appointment/[id]", params: { id: action.id, startsAt: action.startsAt } } as const;
    case "conversation":
      return null;
    default:
      return { pathname: "/studio/gallery/[id]", params: { id: action.id } } as const;
  }
}

export function todayWhatsAppLink(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("https://wa.me/") || value.includes("\\")) return null;
  try {
    const url = new URL(value);
    // Comprobar también el origen que interpreta el mismo parser que la ruta.
    if (url.origin !== "https://wa.me" || !/^\/\d*\/?$/.test(url.pathname)) return null;
    return value;
  } catch {
    return null;
  }
}
