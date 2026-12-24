import { retryDelayMs, type StudioErrorCode } from "../lib/studio/errors.ts";
import { allowedWithoutApp } from "../lib/studio/plan.ts";

/**
 * Lo que el contrato de `/api/studio/v1` pide a todas las llamadas, sin
 * React Native ni Supabase: la sesión y la red entran por `deps`, así se
 * prueba con `node --test`.
 *
 *   401 → refresca la sesión y reintenta una vez; si vuelve a fallar, avisa
 *         para cerrar sesión. Lo que salió con una sesión que ya se dejó
 *         (`endSession`) no avisa de nada.
 *   403 no_studio / email_unverified → avisa para bloquear el modo fotógrafo.
 *   403 mfa_required → la cuenta tiene verificación en dos pasos y la sesión
 *         no puso el código: avisa para pedirlo. Hasta que `/me` responda
 *         bien, las demás rutas ni se mandan.
 *   403 plan_required → el plan (Gratis) no incluye la app: avisa para volver
 *         a pedir `/me` y mostrar la pantalla del plan. Sin cerrar sesión,
 *         sin refrescar el token y sin reintentar. Mientras `/me` diga
 *         `modules.app: false`, las demás rutas ni se mandan.
 *   429 → en lecturas espera unos segundos y reintenta una vez.
 *
 * Sin red no se sabe nada de la sesión: nunca se cierra por eso.
 */

export class StudioApiError extends Error {
  readonly code: StudioErrorCode;
  readonly status: number;
  readonly reason: string | null;
  readonly fields: Record<string, string[]> | null;

  constructor(
    code: StudioErrorCode,
    status: number,
    reason: string | null = null,
    fields: Record<string, string[]> | null = null,
  ) {
    super(reason ? `${code}:${reason}` : code);
    this.name = "StudioApiError";
    this.code = code;
    this.status = status;
    this.reason = reason;
    this.fields = fields;
  }
}

export type StudioHandlers = {
  onUnauthorized: () => void;
  onBlocked: (code: "no_studio" | "email_unverified") => void;
  onPlanRequired: () => void;
  onMfaRequired: () => void;
};

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type RequestOptions = {
  method?: Method;
  body?: unknown;
  query?: Record<string, string | number | null | undefined>;
};

/**
 * Access token de la sesión. `failure`: no se pudo leer ni refrescar por la
 * red (`offline`) o porque Auth no responde (`server`); la sesión sigue
 * guardada, así que no es un «sin sesión».
 */
export type TokenResult = {
  token: string | null;
  failure?: "offline" | "server" | null;
  /** De quién es la sesión, para no repetir una petición con otra cuenta. */
  user?: string | null;
};

export type TransportDeps = {
  /** `…/api/studio/v1`, o vacío sin configurar. */
  base: string;
  token: (forceRefresh: boolean) => Promise<TokenResult>;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  wait?: (ms: number) => Promise<void>;
};

const defaultWait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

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

/** Errores que avisan a los handlers de la sesión. */
const NOTIFIED = new Set(["mfa_required", "plan_required", "no_studio", "email_unverified"]);

export function createStudioTransport(deps: TransportDeps) {
  const wait = deps.wait ?? defaultWait;

  let handlers: StudioHandlers = {
    onUnauthorized: () => {},
    onBlocked: () => {},
    onPlanRequired: () => {},
    onMfaRequired: () => {},
  };

  /**
   * Plan sin la app, según el último `/me` (o un `plan_required`). Las
   * pantallas siguen montadas bajo la del plan; así no piden nada. Las demás
   * rutas esperan al primer `/me` (al abrir, las pantallas se montan antes de
   * que salga) y al que esté en curso, para no adelantarse al plan.
   */
  let planLocked = false;
  /**
   * La sesión no pasó el segundo paso (un `mfa_required`). Igual que con el
   * plan: las pantallas montadas bajo la del código no piden nada hasta que
   * `/me` vuelva a responder.
   */
  let mfaLocked = false;
  /**
   * Cambia al salir o entrar a propósito. No sirve la época del segundo paso:
   * también cambia cuando la sesión vence, y ahí sí hay que avisar.
   */
  let session = 0;
  let markFirstMe: () => void = () => {};
  const firstMe = new Promise<void>((resolve) => {
    markFirstMe = resolve;
  });
  let pendingMe: Promise<unknown> | null = null;

  /** Lanza si la sesión no se pudo leer; sin sesión, `token: null`. */
  async function readToken(forceRefresh: boolean): Promise<TokenResult> {
    const result = await deps.token(forceRefresh);
    if (result.token || !result.failure) return result;
    throw result.failure === "offline"
      ? new StudioApiError("offline", 0)
      : new StudioApiError("server_error", 503);
  }

  async function accessToken(forceRefresh: boolean): Promise<string | null> {
    return (await readToken(forceRefresh)).token;
  }

  async function send(path: string, options: RequestOptions, token: string): Promise<Response> {
    const { method = "GET", body, query } = options;
    const search = query
      ? Object.entries(query)
          .filter(([, value]) => value !== null && value !== undefined && value !== "")
          .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
          .join("&")
      : "";
    try {
      return await deps.fetch(`${deps.base}${path}${search ? `?${search}` : ""}`, {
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

  async function checkPlan(path: string, method: Method): Promise<void> {
    if (allowedWithoutApp(path, method)) return;
    await firstMe;
    if (pendingMe) await pendingMe.catch(() => {});
    if (planLocked) throw new StudioApiError("plan_required", 403);
  }

  async function request<T>(
    path: string,
    options: RequestOptions,
    isCurrent: () => boolean,
  ): Promise<T> {
    const first = await readToken(false);
    let token = first.token;
    if (!token) {
      if (isCurrent()) handlers.onUnauthorized();
      throw new StudioApiError("unauthorized", 401);
    }
    const isRead = (options.method ?? "GET") === "GET";

    /**
     * La petición salió con otra cuenta: su respuesta no habla de la sesión
     * de ahora. No avisa a nadie, no fija bloqueos y no se repite con el
     * token de la cuenta que entró después.
     */
    const otherAccount = async (): Promise<boolean> => {
      const now = await deps.token(false);
      return now.token != null && now.user !== first.user;
    };

    let response = await send(path, options, token);

    if (response.status === 401) {
      if (await otherAccount()) throw new StudioApiError("unauthorized", 401);
      const fresh = await accessToken(true);
      if (fresh) {
        token = fresh;
        response = await send(path, options, token);
      }
      if (!fresh || response.status === 401) {
        if (isCurrent()) handlers.onUnauthorized();
        throw new StudioApiError("unauthorized", 401);
      }
    }

    // Solo lecturas: reintentar una escritura a ciegas podría duplicarla.
    if (response.status === 429 && isRead) {
      await wait(retryDelayMs(response.headers.get("Retry-After")));
      response = await send(path, options, token);
    }

    let error = response.ok ? null : await errorFrom(response);

    // La respuesta es de un token que ya no es el de la sesión (salió antes
    // de poner el código, o con otra cuenta): no dice nada de la de ahora,
    // así que no avisa a nadie. Una lectura de la misma cuenta se repite con
    // el token vigente; una escritura, o lo que pidió otra cuenta, no. Si la
    // sesión de ahora no se puede leer, el error es ese (sin red), no este.
    if (error && NOTIFIED.has(error.code) && (await otherAccount())) throw error;

    if (error?.code === "mfa_required") {
      const current = await readToken(false);
      if (current.token !== token) {
        if (!current.token || !isRead || current.user !== first.user) throw error;
        response = await send(path, options, current.token);
        error = response.ok ? null : await errorFrom(response);
      }
    }

    if (error) {
      // Un `/me` con otro más nuevo en curso tampoco decide ni avisa.
      if (!isCurrent()) throw error;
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

  return {
    /** Lo registra el proveedor de la sesión del estudio. */
    setHandlers(next: StudioHandlers): void {
      handlers = next;
    },

    /** Antes de cerrar sesión o de entrar: lo que esté en camino ya no avisa. */
    endSession(): void {
      session += 1;
    },

    async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
      const mine = session;
      // Soltar el token de push es parte de salir: su 401 no es una expulsión.
      const leaving = path === "/devices" && options.method === "DELETE";
      const live = () => mine === session && !leaving;
      if (!deps.base) throw new StudioApiError("not_configured", 0);
      await checkPlan(path, options.method ?? "GET");
      // Después de la espera: una petición que aguardaba al primer `/me` no
      // sale si ese `/me` pidió el segundo paso.
      if (mfaLocked && path !== "/me") throw new StudioApiError("mfa_required", 403);
      if (path !== "/me") return request<T>(path, options, live);
      // Si mientras tanto salió otro `/me`, este ya no decide los bloqueos:
      // puede ser de la cuenta anterior.
      const current: Promise<T> = request<T>(path, options, () => live() && pendingMe === current);
      pendingMe = current;
      try {
        const me = (await current) as { modules?: { app?: boolean } };
        if (pendingMe === current) {
          planLocked = me.modules?.app === false;
          mfaLocked = false;
        }
        return me as T;
      } finally {
        if (pendingMe === current) pendingMe = null;
        markFirstMe();
      }
    },

    /**
     * Canjea el código de recuperación de la verificación en dos pasos
     * (`POST /mfa/recover`): quita el factor, y la sesión que ya pasó la
     * contraseña vale sin código. Va con la sesión a medias, por eso no pasa
     * por los bloqueos. Repetirlo es seguro: ya canjeado, responde 200.
     */
    async recoverMfa(code: string): Promise<void> {
      if (!deps.base) throw new StudioApiError("not_configured", 0);
      const options: RequestOptions = { method: "POST", body: { code } };
      const token = await accessToken(false);
      if (!token) throw new StudioApiError("unauthorized", 401);
      let response = await send("/mfa/recover", options, token);
      if (response.status === 401) {
        const fresh = await accessToken(true);
        if (!fresh) throw new StudioApiError("unauthorized", 401);
        response = await send("/mfa/recover", options, fresh);
      }
      if (!response.ok) throw await errorFrom(response);
    },
  };
}
