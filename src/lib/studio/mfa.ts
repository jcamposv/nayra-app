/**
 * Verificación en dos pasos del fotógrafo (nayra #69): lo que se puede decidir
 * sin red ni React. Sin imports para probarlo con `node --test`.
 *
 * Con un factor activado, la contraseña deja la sesión en `aal1` y el servidor
 * la rechaza (`403 mfa_required`) hasta poner el código de la app de
 * autenticación, que la sube a `aal2`, o el código de recuperación, que quita
 * el factor.
 */

export const TOTP_LENGTH = 6;

/** Lo escrito o pegado («123 456»), reducido a los dígitos del código. */
export function totpDigits(input: string): string {
  return input.replace(/\D/g, "").slice(0, TOTP_LENGTH);
}

export type Factor = { id: string; factor_type: string; status: string };

/**
 * Lo que la cuenta tiene verificado: el factor TOTP que la app sabe comprobar
 * (el primero, como la web) y si hay de otro tipo (teléfono, llave de acceso),
 * que solo se resuelven en la web.
 */
export function verifiedFactors(factors: readonly Factor[] | null | undefined): {
  totpId: string | null;
  other: boolean;
} {
  const verified = (factors ?? []).filter((factor) => factor.status === "verified");
  return {
    totpId: verified.find((factor) => factor.factor_type === "totp")?.id ?? null,
    other: verified.some((factor) => factor.factor_type !== "totp"),
  };
}

// Mismo formato que la web (`recovery-code-format.ts`): base32 de Crockford.
const RECOVERY_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const RECOVERY_LENGTH = 20;

/**
 * El código de recuperación como se copió (con o sin guiones, en cualquier
 * caja, con O/I/L por 0/1), o `null` si no puede ser uno.
 */
export function normalizeRecoveryCode(input: string): string | null {
  const code = input
    .toUpperCase()
    // También los guiones que pone un editor de texto al pegar (‐ ‑ – — −).
    .replace(/[\s\-\u2010-\u2015\u2212]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (code.length !== RECOVERY_LENGTH) return null;
  for (const char of code) if (!RECOVERY_ALPHABET.includes(char)) return null;
  return code;
}

/**
 * Por qué no pasó el segundo paso. `session`: la sesión a medias ya no existe
 * y toca iniciar sesión de nuevo. `noFactor`: la cuenta ya no tiene la
 * verificación (la quitaron desde la web): la sesión vale sin código.
 * `unsupported`: su verificación no es TOTP. `recoveryLocked`: gastó los
 * intentos del código de recuperación (15 min); `rateLimited`, el límite por
 * IP de la API (segundos). `unavailable`: el servidor todavía no tiene la
 * ruta de recuperación.
 */
export type MfaFailure =
  | "invalid"
  | "invalidRecovery"
  | "tooMany"
  | "recoveryLocked"
  | "rateLimited"
  | "offline"
  | "session"
  | "noFactor"
  | "unsupported"
  | "unavailable"
  | "generic";

/** Fallo del segundo paso ya clasificado: la pantalla solo pone el texto. */
export class MfaError extends Error {
  readonly failure: MfaFailure;
  constructor(failure: MfaFailure) {
    super(failure);
    this.name = "MfaError";
    this.failure = failure;
  }
}

type ErrorShape = { code?: unknown; name?: unknown; status?: unknown; reason?: unknown };

const SESSION_CODES = new Set([
  "session_not_found",
  "session_expired",
  "bad_jwt",
  "no_authorization",
  "refresh_token_not_found",
  "refresh_token_already_used",
  "user_not_found",
  "user_banned",
  // Un hook de intentos que rechaza cierra todas las sesiones.
  "mfa_verification_rejected",
]);

/** Error de Supabase Auth al comprobar el código de 6 dígitos. */
export function totpFailure(error: unknown): MfaFailure {
  if (error instanceof MfaError) return error.failure;
  const { code, name, status } = (error ?? {}) as ErrorShape;
  // Vencido: el código dura 30 s y Auth no distingue «mal» de «tarde».
  if (code === "mfa_verification_failed" || code === "mfa_challenge_expired") return "invalid";
  if (code === "mfa_factor_not_found") return "noFactor";
  if (code === "over_request_rate_limit" || status === 429) return "tooMany";
  // Solo sin respuesta: un 5xx de Auth llega con el mismo nombre y no es la
  // conexión de quien escribe.
  if (status === 0) return "offline";
  if (name === "AuthRetryableFetchError") return "generic";
  if (name === "AuthSessionMissingError" || status === 401) return "session";
  if (typeof code === "string" && SESSION_CODES.has(code)) return "session";
  return "generic";
}

/** Error de `POST /mfa/recover` (`StudioApiError`) al canjear el código. */
export function recoveryFailure(error: unknown): MfaFailure {
  if (error instanceof MfaError) return error.failure;
  const { code, status, reason } = (error ?? {}) as ErrorShape;
  if (code === "invalid_request") return "invalidRecovery";
  if (code === "too_many_requests" || status === 429) {
    return reason === "recovery_attempts" ? "recoveryLocked" : "rateLimited";
  }
  if (code === "offline") return "offline";
  if (code === "unauthorized" || status === 401) return "session";
  // Un servidor anterior a la ruta responde 404: no es un código malo.
  if (status === 404) return "unavailable";
  return "generic";
}

const MESSAGES: Partial<Record<MfaFailure, string>> = {
  invalid: "studio.mfa.errors.invalid",
  invalidRecovery: "studio.mfa.errors.invalidRecovery",
  tooMany: "studio.mfa.errors.tooMany",
  recoveryLocked: "studio.mfa.errors.recoveryLocked",
  rateLimited: "studio.errors.tooManyRequests",
  offline: "errors.offline",
  unsupported: "studio.mfa.errors.unsupported",
  unavailable: "studio.mfa.errors.recoveryUnavailable",
};

/** Texto de un fallo que lanzó el flujo (`MfaError`); cualquier otro, genérico. */
export function mfaErrorKey(error: unknown): string {
  const failure = error instanceof MfaError ? error.failure : "generic";
  return MESSAGES[failure] ?? "errors.generic";
}
