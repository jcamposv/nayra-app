/**
 * Códigos de error de `/api/studio/v1` → clave de texto. La API responde con
 * códigos estables y la app pone los textos. Sin imports para probarlo con
 * `node --test`.
 */

export type StudioErrorCode =
  | "invalid_request"
  | "unauthorized"
  | "forbidden"
  | "no_studio"
  | "email_unverified"
  | "device_email_unverified"
  | "mfa_required"
  | "plan_required"
  | "module_disabled"
  | "not_found"
  | "conflict"
  | "too_many_requests"
  | "server_error"
  | "offline"
  | "not_configured";

const CONFLICTS: Record<string, string> = {
  no_photos: "studio.errors.conflict.noPhotos",
  needs_selection: "studio.errors.conflict.needsSelection",
  finals_missing: "studio.errors.conflict.finalsMissing",
  limit_reached: "studio.errors.conflict.limitReached",
};

const CODES: Record<string, string> = {
  invalid_request: "studio.errors.invalidRequest",
  unauthorized: "studio.errors.unauthorized",
  forbidden: "studio.errors.forbidden",
  no_studio: "studio.blocked.noStudioBody",
  email_unverified: "studio.blocked.emailUnverifiedBody",
  plan_required: "studio.plan.body",
  module_disabled: "studio.errors.moduleDisabled",
  not_found: "studio.errors.notFound",
  too_many_requests: "studio.errors.tooManyRequests",
  offline: "errors.offline",
  not_configured: "studio.errors.notConfigured",
};

export function errorMessageKey(code: string, reason?: string | null): string {
  if (code === "conflict") {
    return (reason && CONFLICTS[reason]) || "studio.errors.conflict.generic";
  }
  return CODES[code] ?? "errors.generic";
}

/** Error que bloquea únicamente el registro del dispositivo de avisos. */
export function isDeviceEmailUnverifiedError(error: unknown): boolean {
  const candidate = (error ?? {}) as { status?: unknown; code?: unknown };
  return candidate.status === 403 && candidate.code === "device_email_unverified";
}

/** Espera antes de reintentar un 429: `Retry-After` acotado a 1–10 s. */
export function retryDelayMs(retryAfter: string | null): number {
  const seconds = retryAfter ? Number(retryAfter) : NaN;
  if (!Number.isFinite(seconds)) return 2000;
  return Math.min(10_000, Math.max(1000, seconds * 1000));
}

/**
 * Al abrir la app: ¿hay una sesión que cargar? También cuando no se pudo
 * leer por la red (token vencido y sin conexión): sigue guardada, y cargarla
 * muestra el error de conexión y reintenta en vez de mandar al inicio.
 */
export function hasSessionToLoad(read: { session: unknown; error: unknown }): boolean {
  return read.session != null || authReadFailure(read.error) !== null;
}

/**
 * Por qué Supabase Auth no pudo dar la sesión, cuando NO es que no exista:
 * sin red (`offline`) o Auth caído (`server`). En los dos casos la sesión
 * sigue guardada en el teléfono; cualquier otro error, `null`.
 */
export function authReadFailure(error: unknown): "offline" | "server" | null {
  const { name, status } = (error ?? {}) as { name?: unknown; status?: unknown };
  if (name !== "AuthRetryableFetchError") return null;
  return status === 0 ? "offline" : "server";
}
