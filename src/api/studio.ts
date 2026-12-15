import { getSupabase, isStudioConfigured } from "@/lib/studio/supabase";
import { retryDelayMs, type StudioErrorCode } from "@/lib/studio/errors";
import { allowedWithoutApp } from "@/lib/studio/plan";

/**
 * Cliente de `/api/studio/v1` (contrato: `src/app/api/studio/v1/CONTRACT.md`
 * en el repo web). Manda el `access_token` de Supabase y resuelve aquí lo que
 * el contrato pide a todas las llamadas:
 *
 *   401 → refresca la sesión y reintenta una vez; si vuelve a fallar, avisa
 *         para cerrar sesión.
 *   403 no_studio / email_unverified → avisa para bloquear el modo fotógrafo.
 *   403 mfa_required → la cuenta tiene verificación en dos pasos y la sesión
 *         no puso el código: avisa para pedirlo. Hasta que `/me` responda
 *         bien, las demás rutas ni se mandan.
 *   403 plan_required → el plan (Gratis) no incluye la app: avisa para volver
 *         a pedir `/me` y mostrar la pantalla del plan. Sin cerrar sesión,
 *         sin refrescar el token y sin reintentar. Mientras `/me` diga
 *         `modules.app: false`, las demás rutas ni se mandan.
 *   429 → en lecturas espera unos segundos y reintenta una vez.
 */

export const API_BASE = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/$/, "");
const BASE = `${API_BASE}/api/studio/v1`;

export class StudioApiError extends Error {
  constructor(
    readonly code: StudioErrorCode,
    readonly status: number,
    readonly reason: string | null = null,
    readonly fields: Record<string, string[]> | null = null,
  ) {
    super(reason ? `${code}:${reason}` : code);
    this.name = "StudioApiError";
  }
}

type Handlers = {
  onUnauthorized: () => void;
  onBlocked: (code: "no_studio" | "email_unverified") => void;
  onPlanRequired: () => void;
  onMfaRequired: () => void;
};

let handlers: Handlers = {
  onUnauthorized: () => {},
  onBlocked: () => {},
  onPlanRequired: () => {},
  onMfaRequired: () => {},
};

/** Lo registra el proveedor de la sesión del estudio. */
export function setStudioApiHandlers(next: Handlers): void {
  handlers = next;
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

type Options = {
  method?: Method;
  body?: unknown;
  query?: Record<string, string | number | null | undefined>;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function accessToken(forceRefresh: boolean): Promise<string | null> {
  const auth = getSupabase().auth;
  if (forceRefresh) {
    const { data, error } = await auth.refreshSession();
    if (error) return null;
    return data.session?.access_token ?? null;
  }
  const { data } = await auth.getSession();
  return data.session?.access_token ?? null;
}

async function send(path: string, options: Options, token: string): Promise<Response> {
  const { method = "GET", body, query } = options;
  const search = query
    ? Object.entries(query)
        .filter(([, value]) => value !== null && value !== undefined && value !== "")
        .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
        .join("&")
    : "";
  try {
    return await fetch(`${BASE}${path}${search ? `?${search}` : ""}`, {
      method,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new StudioApiError("offline", 0);
  }
}

/**
 * Plan sin la app, según el último `/me` (o un `plan_required`). Las pantallas
 * siguen montadas bajo la del plan; así no piden nada. Las demás rutas
 * esperan al primer `/me` (al abrir, las pantallas se montan antes de que
 * salga) y al que esté en curso, para no adelantarse al plan.
 */
let planLocked = false;
let markFirstMe: () => void = () => {};
const firstMe = new Promise<void>((resolve) => {
  markFirstMe = resolve;
});
let pendingMe: Promise<unknown> | null = null;

async function checkPlan(path: string, method: Method): Promise<void> {
  if (allowedWithoutApp(path, method)) return;
  await firstMe;
  if (pendingMe) await pendingMe.catch(() => {});
  if (planLocked) throw new StudioApiError("plan_required", 403);
}

/**
 * La sesión no pasó el segundo paso (un `mfa_required`). Igual que con el
 * plan: las pantallas montadas bajo la del código no piden nada hasta que
 * `/me` vuelva a responder.
 */
let mfaLocked = false;

async function errorFrom(response: Response): Promise<StudioApiError> {
  const payload = (await response.json().catch(() => null)) as {
    error?: string;
    reason?: string;
    fields?: Record<string, string[]>;
  } | null;
  const code = (payload?.error ??
    (response.status === 429 ? "too_many_requests" : "server_error")) as StudioErrorCode;
  return new StudioApiError(code, response.status, payload?.reason ?? null, payload?.fields ?? null);
}

/**
 * Canjea el código de recuperación de la verificación en dos pasos
 * (`POST /mfa/recover`): quita el factor, y la sesión que ya pasó la
 * contraseña vale sin código. Va con la sesión a medias, por eso no pasa por
 * `studioRequest`.
 */
export async function recoverMfa(code: string): Promise<void> {
  if (!isStudioConfigured || !API_BASE) throw new StudioApiError("not_configured", 0);
  const token = await accessToken(false);
  if (!token) throw new StudioApiError("unauthorized", 401);
  const response = await send("/mfa/recover", { method: "POST", body: { code } }, token);
  if (!response.ok) throw await errorFrom(response);
}

export async function studioRequest<T>(path: string, options: Options = {}): Promise<T> {
  if (!isStudioConfigured || !API_BASE) throw new StudioApiError("not_configured", 0);
  if (mfaLocked && path !== "/me") throw new StudioApiError("mfa_required", 403);
  await checkPlan(path, options.method ?? "GET");
  if (path !== "/me") return request<T>(path, options);
  const current = request<T>(path, options);
  pendingMe = current;
  try {
    const me = (await current) as { modules?: { app?: boolean } };
    planLocked = me.modules?.app === false;
    mfaLocked = false;
    return me as T;
  } finally {
    if (pendingMe === current) pendingMe = null;
    markFirstMe();
  }
}

async function request<T>(path: string, options: Options): Promise<T> {
  let token = await accessToken(false);
  if (!token) {
    handlers.onUnauthorized();
    throw new StudioApiError("unauthorized", 401);
  }

  let response = await send(path, options, token);

  if (response.status === 401) {
    token = await accessToken(true);
    if (token) response = await send(path, options, token);
    if (!token || response.status === 401) {
      handlers.onUnauthorized();
      throw new StudioApiError("unauthorized", 401);
    }
  }

  // Solo lecturas: reintentar una escritura a ciegas podría duplicarla.
  if (response.status === 429 && (options.method ?? "GET") === "GET") {
    await wait(retryDelayMs(response.headers.get("Retry-After")));
    response = await send(path, options, token);
  }

  if (!response.ok) {
    const error = await errorFrom(response);
    const { code } = error;
    if (code === "no_studio" || code === "email_unverified") handlers.onBlocked(code);
    if (code === "plan_required") {
      planLocked = true;
      handlers.onPlanRequired();
    }
    if (code === "mfa_required") {
      mfaLocked = true;
      handlers.onMfaRequired();
    }
    throw error;
  }

  return (await response.json()) as T;
}

// ─── Tipos del contrato ────────────────────────────────────────────────────

export type Me = {
  user: { id: string; email: string; emailVerified: boolean };
  studio: { id: string; name: string; locale: string; timezone: string; currency: string };
  /** `upgradeUrl`: la facturación en la web (nayra #109). */
  plan: { id: string; paying: boolean; upgradeUrl?: string };
  /** `app: false` en Gratis: la app no está en el plan (nayra #109). */
  modules: { app?: boolean; galleries: boolean; agenda: boolean; finance: boolean };
};

export type SelectionState = "none" | "in_progress" | "submitted";

export type StudioGallery = {
  id: string;
  title: string;
  clientName: string | null;
  status: string;
  workflow: "edited" | "proofing" | string;
  appOnly: boolean;
  createdAt: string;
  publishedAt: string | null;
  expiresAt: string | null;
  /**
   * Miniatura de 640px de la portada, firmada (~2 h). `null` sin fotos
   * listas; ausente en backends anteriores.
   */
  coverUrl?: string | null;
  selection: {
    state: SelectionState;
    count: number;
    submittedAt: string | null;
    limit: number | null;
  };
  activity: {
    views: number;
    lastViewedAt: string | null;
    downloads: number;
    lastDownloadAt: string | null;
    activeCodes: number;
  };
};

export type Share = {
  title: string;
  clientName: string | null;
  url: string | null;
  appCode: string | null;
  published: boolean;
  appOnly: boolean;
};

export type GalleryDetail = StudioGallery & { clientNote: string | null; share: Share };

export type SelectionPhoto = {
  photoId: string;
  code: string;
  filename: string;
  rawFilename: string | null;
  finalFilename: string | null;
  note: string | null;
  thumbUrl: string | null;
};

export type SelectionDetail = {
  gallery: {
    id: string;
    title: string;
    workflow: string;
    createdAt: string;
    clientNote: string | null;
    selection: { state: SelectionState; count: number; submittedAt: string | null };
  };
  photos: SelectionPhoto[];
};

export type DownloadCode = {
  id: string;
  scope: "all" | "selected";
  state: "active" | "revoked" | "expired" | "exhausted";
  maxUses: number | null;
  usedCount: number;
  lastUsedAt: string | null;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  frozenPhotoCount: number | null;
};

export type NewDownloadCode = {
  scope: "all" | "selected";
  expiresInDays: number;
  maxUses: number | null;
  sendEmail: boolean;
  sendWhatsApp: boolean;
};

export type CreatedDownloadCode = {
  code: string;
  id: string;
  expiresAt: string;
  noticeHeld: boolean;
};

export type AppointmentType = { id: string; name: string; color: string; position: number };

export type Appointment = {
  id: string;
  title: string;
  clientName: string | null;
  clientEmail: string | null;
  clientPhone: string | null;
  startsAt: string;
  endsAt: string;
  location: string | null;
  /** Solo lo trae el backend con edición parcial (nayra #74). */
  mapsUrl?: string | null;
  notes: string | null;
  status: "scheduled" | "completed" | "cancelled";
  clientConfirmedAt: string | null;
  clientResponse: "confirmed" | "reschedule" | null;
  priceCents: number | null;
  paidCents: number | null;
  typeId: string | null;
};

export type AppointmentInput = {
  title: string;
  startsAt: string;
  endsAt: string;
  typeId?: string | null;
  clientName?: string;
  clientEmail?: string;
  clientPhone?: string;
  location?: string;
  mapsUrl?: string;
  notes?: string;
  whenLabel?: string;
  priceCents?: number | null;
  depositCents?: number | null;
  sendEmail: boolean;
  sendWhatsApp: boolean;
};

export type QuietHours = {
  enabled: boolean;
  start: string;
  end: string;
  timezone: string | null;
};

export type NotificationPreferences = {
  selectionSubmitted: boolean;
  extraPhotosRequested: boolean;
  downloadActivity: boolean;
  /** Push de «abrieron tu galería» y «descargaron la galería completa». */
  galleryActivity: boolean;
  paymentRecorded: boolean;
  appointmentReminder: boolean;
  quietHours: QuietHours;
};

export type PreferencesPatch = Partial<Omit<NotificationPreferences, "quietHours">> & {
  quietHours?: Partial<QuietHours>;
};

// ─── Rutas ─────────────────────────────────────────────────────────────────

export const getMe = () => studioRequest<Me>("/me");

export const listGalleries = (cursor: string | null, limit = 50) =>
  studioRequest<{ galleries: StudioGallery[]; nextCursor: string | null }>("/galleries", {
    query: { limit, cursor },
  });

export const getGallery = (id: string) =>
  studioRequest<{ gallery: GalleryDetail }>(`/galleries/${encodeURIComponent(id)}`);

export const getSelection = (id: string) =>
  studioRequest<SelectionDetail>(`/galleries/${encodeURIComponent(id)}/selection`);

export const getShare = (id: string) =>
  studioRequest<Share>(`/galleries/${encodeURIComponent(id)}/share`);

export const listDownloadCodes = (galleryId: string) =>
  studioRequest<{ codes: DownloadCode[] }>(
    `/galleries/${encodeURIComponent(galleryId)}/download-codes`,
  );

export const createDownloadCode = (galleryId: string, input: NewDownloadCode) =>
  studioRequest<CreatedDownloadCode>(
    `/galleries/${encodeURIComponent(galleryId)}/download-codes`,
    { method: "POST", body: input },
  );

export const revokeDownloadCode = (codeId: string) =>
  studioRequest<{ revoked: true; galleryId: string }>(
    `/download-codes/${encodeURIComponent(codeId)}/revoke`,
    { method: "POST", body: {} },
  );

export const listAppointments = (from: string, to: string) =>
  studioRequest<{ appointments: Appointment[]; types: AppointmentType[] }>("/appointments", {
    query: { from, to },
  });

export const createAppointment = (input: AppointmentInput) =>
  studioRequest<{ id: string; noticeHeld: boolean; depositFailed: boolean }>("/appointments", {
    method: "POST",
    body: input,
  });

export const updateAppointment = (id: string, input: AppointmentInput) =>
  studioRequest<{ id: string; noticeHeld: boolean }>(`/appointments/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: input,
  });

/**
 * Edición parcial (`PATCH`, nayra #74): solo los campos presentes cambian y
 * `null` vacía los opcionales. Usarla solo si `supportsPartialEdit`.
 */
export const patchAppointment = (id: string, body: Record<string, unknown>) =>
  studioRequest<{ id: string; noticeHeld: boolean }>(`/appointments/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body,
  });

export const cancelAppointment = (
  id: string,
  body: { sendEmail: boolean; sendWhatsApp: boolean; whenLabel?: string },
) =>
  studioRequest<{ id: string; noticeHeld: boolean }>(
    `/appointments/${encodeURIComponent(id)}/cancel`,
    { method: "POST", body },
  );

export const listAppointmentTypes = () =>
  studioRequest<{ types: AppointmentType[] }>("/appointment-types");

export const createAppointmentType = (input: { name: string; color: string; position?: number }) =>
  studioRequest<{ type: AppointmentType }>("/appointment-types", { method: "POST", body: input });

export const updateAppointmentType = (
  id: string,
  input: Partial<{ name: string; color: string; position: number }>,
) =>
  studioRequest<{ type: AppointmentType }>(`/appointment-types/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: input,
  });

export const deleteAppointmentType = (id: string) =>
  studioRequest<{ deleted: true }>(`/appointment-types/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });

export const registerDevice = (input: {
  expoPushToken: string;
  platform: "ios" | "android";
  appVersion: string;
  locale: string;
  installationId: string;
}) => studioRequest<{ id: string; created: boolean }>("/devices", { method: "POST", body: input });

export const unregisterDevice = (expoPushToken: string) =>
  studioRequest<{ removed: number }>("/devices", { method: "DELETE", body: { expoPushToken } });

export const getNotificationPreferences = () =>
  studioRequest<{ preferences: NotificationPreferences; studioTimezone: string }>(
    "/notification-preferences",
  );

export const updateNotificationPreferences = (patch: PreferencesPatch) =>
  studioRequest<{ preferences: NotificationPreferences; studioTimezone: string }>(
    "/notification-preferences",
    { method: "PUT", body: patch },
  );
