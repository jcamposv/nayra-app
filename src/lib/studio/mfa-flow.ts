import {
  MfaError,
  recoveryFailure,
  totpFailure,
  verifiedFactors,
  type Factor,
  type MfaFailure,
} from "./mfa.ts";
import { withinTimeout } from "../with-timeout.ts";

/**
 * El segundo paso del inicio de sesión, sin React ni Supabase: quién espera
 * el código, qué pasa con cada respuesta y qué se hace con las que llegan
 * tarde. La sesión y la red entran por `deps` para probarlo con `node --test`.
 *
 * Cada inicio de sesión, cancelación o expulsión abre una época nueva. Una
 * verificación que responde en otra época ya no es de nadie: no cambia el
 * estado ni muestra errores, y si dejó una sesión guardada, se retira.
 */

export type MfaFlowDeps = {
  auth: {
    listFactors: () => Promise<{ data: { all: Factor[] } | null; error: unknown }>;
    challengeAndVerify: (params: { factorId: string; code: string }) => Promise<{ error: unknown }>;
    refreshSession: () => Promise<{ error: unknown }>;
    /** Solo este teléfono. */
    signOut: () => Promise<{ error: unknown }>;
  };
  /** `POST /mfa/recover`; lanza el error de la ruta. */
  recover: (code: string) => Promise<void>;
  /** Tope de espera de una verificación antes de devolver el control. */
  timeoutMs?: number;
  /** Tope del refresco de sesión tras quitar el factor: después se entra igual. */
  refreshTimeoutMs?: number;
};

export type MfaFlowHandlers = {
  /** Pide `/me` y deja el estado que corresponda. */
  loadProfile: () => Promise<void>;
  setStatus: (status: "mfa" | "loading" | "signedOut") => void;
  /** La sesión ya no sirve: se borra la local y se vuelve al inicio. */
  expire: () => void;
  /** El código de recuperación quitó la verificación de la cuenta. */
  onRecovered: () => void;
  /** Fallo inesperado. Solo el motivo: nunca el código ni el token. */
  warn: (code: unknown, status: unknown) => void;
};

const VERIFY_TIMEOUT_MS = 15_000;
const REFRESH_TIMEOUT_MS = 5_000;

export function createMfaFlow(deps: MfaFlowDeps) {
  const timeoutMs = deps.timeoutMs ?? VERIFY_TIMEOUT_MS;
  const refreshTimeoutMs = deps.refreshTimeoutMs ?? REFRESH_TIMEOUT_MS;

  let handlers: MfaFlowHandlers = {
    loadProfile: async () => {},
    setStatus: () => {},
    expire: () => {},
    onRecovered: () => {},
    warn: () => {},
  };

  let epoch = 0;
  /** Hay una sesión de esta época (desde la contraseña hasta salir). */
  let active = false;
  /**
   * El código solo se pide justo después de escribir la contraseña. Un
   * `mfa_required` que llega de otro modo (la app se cerró en ese paso, la
   * verificación se activó en la web, o ya se puso el código) vuelve al
   * inicio de sesión: así no hay bucle.
   */
  let awaiting = false;
  let factors: readonly Factor[] | null = null;
  let recovering: Promise<void> | null = null;
  let leaving: Promise<unknown> = Promise.resolve();

  function reset(): void {
    epoch += 1;
    active = false;
    awaiting = false;
    factors = null;
  }

  /**
   * Ese intento ya no tiene a quién responder: cambió la época, o el paso se
   * resolvió con otro intento mientras este seguía en el aire.
   */
  function settled(mine: number): boolean {
    return mine !== epoch || !awaiting;
  }

  function warn(cause: unknown): void {
    const { code, status } = (cause ?? {}) as { code?: unknown; status?: unknown };
    handlers.warn(code, status);
  }

  /** El trabajo sigue aunque venza el tope: su respuesta se atiende igual. */
  function withDeadline(work: Promise<void>): Promise<void> {
    // Un fallo que llega después del tope ya no tiene quien lo muestre.
    work.catch(() => {});
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<void>((_, reject) => {
      timer = setTimeout(() => reject(new MfaError("offline")), timeoutMs);
    });
    return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
  }

  /** `true` si el código subió la sesión; `false` si la cuenta ya no tiene verificación. */
  async function checkTotp(code: string): Promise<boolean> {
    let found = verifiedFactors(factors);
    if (!found.totpId) {
      const { data, error } = await deps.auth.listFactors();
      if (error) throw error;
      factors = data?.all ?? [];
      found = verifiedFactors(factors);
    }
    if (!found.totpId) {
      if (found.other) throw new MfaError("unsupported");
      return false;
    }
    const { error } = await deps.auth.challengeAndVerify({ factorId: found.totpId, code });
    if (error) throw error;
    return true;
  }

  /**
   * La copia de la cuenta guardada en el teléfono todavía trae el factor que
   * ya no existe. Si el refresco falla o tarda (sin red, auth-js reintenta
   * medio minuto) se entra igual: el token sirve y, al abrir la app, decide
   * `/me` y no esa copia.
   */
  async function refresh(): Promise<void> {
    const work = deps.auth
      .refreshSession()
      .then(({ error }) => {
        if (error) warn(error);
      })
      .catch(warn);
    await withinTimeout(work, refreshTimeoutMs, undefined);
  }

  async function enter(): Promise<void> {
    awaiting = false;
    handlers.setStatus("loading");
    await handlers.loadProfile();
  }

  /** Lanza el fallo clasificado, o resuelve si la sesión se dio por perdida. */
  function fail(failure: MfaFailure, cause: unknown): void {
    if (failure === "session") {
      handlers.expire();
      return;
    }
    if (failure === "generic") warn(cause);
    throw new MfaError(failure);
  }

  async function runVerify(code: string): Promise<void> {
    const mine = epoch;
    let verified = false;
    try {
      verified = await checkTotp(code);
    } catch (cause) {
      if (settled(mine)) return;
      const failure = totpFailure(cause);
      if (failure !== "noFactor") return fail(failure, cause);
      factors = null;
    }
    if (mine !== epoch) {
      // Llegó tarde y dejó guardada una sesión que nadie espera. Si entre
      // tanto entró otra cuenta, la suya quedó pisada: fuera también.
      if (verified) {
        if (active) handlers.expire();
        else void deps.auth.signOut().catch(() => {});
      }
      return;
    }
    // Otro intento (tras vencer el tope de este) ya resolvió el paso.
    if (!awaiting) return;
    if (!verified) {
      await refresh();
      if (settled(mine)) return;
    }
    await enter();
  }

  async function runRecover(code: string): Promise<void> {
    const mine = epoch;
    try {
      await deps.recover(code);
    } catch (cause) {
      if (settled(mine)) return;
      return fail(recoveryFailure(cause), cause);
    }
    // Ya dentro por otro intento: este 200 es el de «nada pendiente».
    if (mine === epoch && !awaiting) return;
    // También si se tocó volver: la cuenta quedó sin verificación.
    handlers.onRecovered();
    if (mine !== epoch) return;
    factors = null;
    await refresh();
    if (settled(mine)) return;
    await enter();
  }

  return {
    setHandlers(next: MfaFlowHandlers): void {
      handlers = next;
    },

    /** La contraseña pasó: desde aquí un `mfa_required` pide el código. */
    begin(accountFactors: readonly Factor[] | null | undefined): void {
      reset();
      active = true;
      awaiting = true;
      factors = accountFactors ?? null;
    },

    /** `/me` respondió: la sesión ya no está en el segundo paso. */
    profileLoaded(): void {
      awaiting = false;
    },

    mfaRequired(): void {
      if (awaiting) handlers.setStatus("mfa");
      else handlers.expire();
    },

    /** La sesión terminó por otro camino (expulsión o cierre de sesión). */
    reset,

    /**
     * Época de la sesión: quien espera una respuesta la compara al recibirla
     * y, si cambió, la descarta (era de una sesión que ya no está).
     */
    epoch(): number {
      return epoch;
    },

    /** Lo que quede de una salida anterior, para no pisar un inicio nuevo. */
    idle(): Promise<unknown> {
      return leaving;
    },

    /** El código de 6 dígitos. Lanza `MfaError`. */
    verify(code: string): Promise<void> {
      return withDeadline(runVerify(code));
    },

    /** El código de recuperación. Dos envíos seguidos son una sola petición. */
    recover(code: string): Promise<void> {
      if (recovering) return recovering;
      const current = withDeadline(runRecover(code));
      recovering = current;
      const clear = () => {
        if (recovering === current) recovering = null;
      };
      current.then(clear, clear);
      return current;
    },

    /** Volver al inicio de sesión desde el segundo paso. */
    cancel(): Promise<void> {
      reset();
      handlers.setStatus("signedOut");
      const done = deps.auth
        .signOut()
        .then(({ error }) => {
          if (error) warn(error);
        })
        .catch(warn);
      leaving = done;
      return done;
    },
  };
}

export type MfaFlow = ReturnType<typeof createMfaFlow>;
