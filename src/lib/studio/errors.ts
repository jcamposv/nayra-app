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

/** Espera antes de reintentar un 429: `Retry-After` acotado a 1–10 s. */
export function retryDelayMs(retryAfter: string | null): number {
  const seconds = retryAfter ? Number(retryAfter) : NaN;
  if (!Number.isFinite(seconds)) return 2000;
  return Math.min(10_000, Math.max(1000, seconds * 1000));
}
