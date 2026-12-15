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

/** La sesión guardada pasó la contraseña pero le falta el código. */
export function isHalfSession(level: {
  currentLevel: string | null;
  nextLevel: string | null;
}): boolean {
  return level.nextLevel === "aal2" && level.currentLevel !== "aal2";
}

/** Factor TOTP verificado de la cuenta, o `null` si no la tiene activada. */
export function verifiedTotpFactorId(
  factors: readonly { id: string; factor_type: string; status: string }[] | null | undefined,
): string | null {
  return (
    factors?.find((factor) => factor.factor_type === "totp" && factor.status === "verified")?.id ??
    null
  );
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
    .replace(/[\s-]/g, "")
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
 * `unavailable`: el servidor todavía no tiene la ruta de recuperación.
 */
export type MfaFailure =
  | "invalid"
  | "invalidRecovery"
  | "tooMany"
  | "offline"
  | "session"
  | "noFactor"
  | "unavailable"
  | "generic";

type ErrorShape = { code?: unknown; name?: unknown; status?: unknown };

const SESSION_CODES = new Set([
  "session_not_found",
  "session_expired",
  "bad_jwt",
  "no_authorization",
  "refresh_token_not_found",
  "refresh_token_already_used",
  "user_not_found",
  "user_banned",
]);

/** Error de Supabase Auth al comprobar el código de 6 dígitos. */
export function totpFailure(error: unknown): MfaFailure {
  const { code, name, status } = (error ?? {}) as ErrorShape;
  // Vencido: el código dura 30 s y Auth no distingue «mal» de «tarde».
  if (code === "mfa_verification_failed" || code === "mfa_challenge_expired") return "invalid";
  if (code === "mfa_factor_not_found") return "noFactor";
  if (code === "over_request_rate_limit" || status === 429) return "tooMany";
  if (name === "AuthRetryableFetchError" || status === 0) return "offline";
  if (name === "AuthSessionMissingError" || status === 401) return "session";
  if (typeof code === "string" && SESSION_CODES.has(code)) return "session";
  return "generic";
}

/** Error de `POST /mfa/recover` (`StudioApiError`) al canjear el código. */
export function recoveryFailure(error: unknown): MfaFailure {
  const { code, status } = (error ?? {}) as ErrorShape;
  if (code === "invalid_request") return "invalidRecovery";
  if (code === "too_many_requests" || status === 429) return "tooMany";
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
  offline: "errors.offline",
  unavailable: "studio.mfa.errors.recoveryUnavailable",
};

export function mfaFailureKey(failure: MfaFailure): string {
  return MESSAGES[failure] ?? "errors.generic";
}
