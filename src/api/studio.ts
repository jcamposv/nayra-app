import {
  createStudioTransport,
  StudioApiError,
  type RequestOptions,
  type StudioHandlers,
  type TokenResult,
} from "@/api/studio-transport";
import { authReadFailure } from "@/lib/studio/errors";
import { loadToday } from "@/lib/studio/today";
import { getSupabase, isStudioConfigured } from "@/lib/studio/supabase";

/**
 * Cliente de `/api/studio/v1` (contrato: `src/app/api/studio/v1/CONTRACT.md`
 * en el repo web). Manda el `access_token` de Supabase; lo que el contrato
 * pide a todas las llamadas vive en `studio-transport.ts`.
 */

export const API_BASE = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/$/, "");

export { StudioApiError };

async function sessionToken(forceRefresh: boolean): Promise<TokenResult> {
  const auth = getSupabase().auth;
  const { data, error } = forceRefresh ? await auth.refreshSession() : await auth.getSession();
  return {
    token: data.session?.access_token ?? null,
    failure: authReadFailure(error),
    user: data.session?.user.id ?? null,
  };
}

const transport = createStudioTransport({
  base: isStudioConfigured && API_BASE ? `${API_BASE}/api/studio/v1` : "",
  token: sessionToken,
  fetch: (url, init) => fetch(url, init),
});

/** Lo registra el proveedor de la sesión del estudio. */
export function setStudioApiHandlers(next: StudioHandlers): void {
  transport.setHandlers(next);
}

export const recoverMfa = transport.recoverMfa;
export const endStudioSession = transport.endSession;

export function studioRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return transport.request<T>(path, options);
}

// ─── Tipos del contrato ────────────────────────────────────────────────────

export type Me = {
  user: { id: string; email: string; emailVerified: boolean };
  studio: { id: string; name: string; locale: string; timezone: string; currency: string };
  /** `upgradeUrl`: la facturación en la web (nayra #109). */
  plan: {
    id: string;
    paying: boolean;
    upgradeUrl?: string;
    /**
     * Por qué el plan no incluye la app. `"trial_ended"`: terminó la prueba y
     * quedó en Gratis sin haber pagado. Ausente en el servidor actual.
     */
    appLockReason?: string | null;
  };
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

export const getToday = () => loadToday(() => studioRequest("/today"));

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
