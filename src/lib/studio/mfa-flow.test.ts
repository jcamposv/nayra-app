import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

import { createStudioTransport, StudioApiError } from "../../api/studio-transport.ts";
import { createMfaFlow } from "./mfa-flow.ts";
import { MfaError, type Factor } from "./mfa.ts";

/**
 * La app sin pantallas: la capa de peticiones y el flujo del segundo paso de
 * verdad, cableados como en `studio-context.tsx`, contra un Supabase Auth y
 * un servidor de mentira.
 */

type Account = { id: string; factors: Factor[] };
type Session = { token: string; account: Account; aal: 1 | 2; factors: Factor[] };

const TOTP: Factor = { id: "f1", factor_type: "totp", status: "verified" };
const RECOVERY = "0123456789ABCDEFGHJK";
const account = (id: string, factors: Factor[] = []): Account => ({ id, factors });

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const NETWORK_ERROR = { name: "AuthRetryableFetchError", status: 0 };

/** Lo que vive fuera del proceso: el servidor, Auth y lo guardado en el teléfono. */
function makeWorld() {
  let serial = 0;
  const world = {
    /** Sesión guardada (SecureStore), con su copia de los factores. */
    stored: null as Session | null,
    /** Tokens que el servidor da por buenos. */
    live: new Map<string, Session>(),
    apiOnline: true,
    authOnline: true,
    /** El token guardado venció: leer la sesión exige refrescarla. */
    tokenExpired: false,
    /** Auth rechaza el refresco: la sesión se pierde de verdad. */
    refreshRejected: false,
    recoverRoute: true,
    /** Nivel con el que Auth deja la sesión tras un código correcto. */
    verifiedAal: 2 as 1 | 2,
    sent: [] as string[],
    refreshes: 0,
    /** Deja en el aire la respuesta de la próxima petición a la API. */
    hold: null as Promise<void> | null,

    issue(owner: Account, aal: 1 | 2): Session {
      serial += 1;
      const session = {
        token: `${owner.id}-aal${aal}-${serial}`,
        account: owner,
        aal,
        factors: [...owner.factors],
      };
      world.live.set(session.token, session);
      return session;
    },

    /** `auth.refreshSession()`, y lo que hace `getSession()` con el token vencido. */
    async refresh(): Promise<{ error: unknown }> {
      world.refreshes += 1;
      if (!world.authOnline) return { error: NETWORK_ERROR };
      if (world.refreshRejected || !world.stored) {
        world.stored = null;
        return { error: { name: "AuthApiError", status: 400, code: "refresh_token_not_found" } };
      }
      world.stored = world.issue(world.stored.account, world.stored.aal);
      world.tokenExpired = false;
      return { error: null };
    },

    /** `/api/studio/v1`. */
    async serve(url: string, init: RequestInit): Promise<Response> {
      if (!world.apiOnline) throw new TypeError("Network request failed");
      const path = url.replace("https://api.test", "");
      const token = String((init.headers as Record<string, string>).Authorization).slice(7);
      world.sent.push(`${init.method} ${path} ${token}`);
      // El servidor decide al llegar la petición; la respuesta puede tardar.
      const session = world.live.get(token);
      const pending = session ? session.aal === 1 && session.account.factors.length > 0 : false;
      const hold = world.hold;
      world.hold = null;
      if (hold) await hold;
      if (!session) return json(401, { error: "unauthorized" });
      if (path === "/mfa/recover") {
        if (!world.recoverRoute) return new Response("<html>", { status: 404 });
        if (pending) session.account.factors = [];
        return json(200, { recovered: true });
      }
      if (pending) return json(403, { error: "mfa_required" });
      return path === "/me" ? json(200, { modules: { app: true } }) : json(200, { ok: path });
    },
  };
  return world;
}

type World = ReturnType<typeof makeWorld>;

/** Un proceso de la app sobre ese mundo. */
function openApp(world: World, options: { timeoutMs?: number } = {}) {
  const state = { status: "loading", expired: false, recovered: 0 };
  let verifyGate: Promise<void> | null = null;

  const transport = createStudioTransport({
    base: "https://api.test",
    token: async (forceRefresh) => {
      if (forceRefresh || (world.tokenExpired && world.stored)) {
        const { error } = await world.refresh();
        if (error === NETWORK_ERROR) return { token: null, failure: "offline" };
      }
      return { token: world.stored?.token ?? null };
    },
    fetch: (url, init) => world.serve(url, init),
    wait: async () => {},
  });

  const flow = createMfaFlow({
    timeoutMs: options.timeoutMs ?? 1_000,
    auth: {
      listFactors: async () => ({ data: { all: world.stored?.account.factors ?? [] }, error: null }),
      // Auth comprueba el código al llegar la petición. Cuando llega la
      // respuesta, auth-js guarda la sesión nueva sin mirar qué hay guardado.
      challengeAndVerify: async ({ factorId, code }) => {
        if (!world.authOnline) return { error: NETWORK_ERROR };
        const owner = world.stored?.account;
        if (!owner) return { error: { name: "AuthSessionMissingError", status: 400 } };
        const known = owner.factors.some((factor) => factor.id === factorId);
        const gate = verifyGate;
        verifyGate = null;
        if (gate) await gate;
        if (!known) return { error: { code: "mfa_factor_not_found", status: 404 } };
        if (code !== "123456") return { error: { code: "mfa_verification_failed", status: 422 } };
        world.stored = world.issue(owner, world.verifiedAal);
        return { error: null };
      },
      refreshSession: () => world.refresh(),
      signOut: async () => {
        world.stored = null;
        return { error: null };
      },
    },
    recover: transport.recoverMfa,
  });

  const loadMe = async () => {
    try {
      await transport.request("/me");
      flow.profileLoaded();
      state.status = "ready";
    } catch (cause) {
      const code = cause instanceof StudioApiError ? cause.code : "";
      if (code === "unauthorized" || code === "mfa_required") return;
      state.status = "error";
    }
  };
  const expire = () => {
    flow.reset();
    state.expired = true;
    state.status = "signedOut";
    world.stored = null;
  };
  transport.setHandlers({
    onUnauthorized: expire,
    onBlocked: () => {},
    onPlanRequired: () => {},
    onMfaRequired: flow.mfaRequired,
  });
  flow.setHandlers({
    loadProfile: loadMe,
    setStatus: (status) => {
      state.status = status;
    },
    expire,
    onRecovered: () => {
      state.recovered += 1;
    },
    warn: () => {},
  });

  return {
    state,
    flow,
    transport,
    /** Arranque: con sesión guardada decide `/me`, no la copia del teléfono. */
    async boot() {
      if (world.stored) await loadMe();
      else state.status = "signedOut";
    },
    async signIn(owner: Account) {
      await flow.idle();
      world.stored = world.issue(owner, 1);
      flow.begin(world.stored.factors);
      state.expired = false;
      state.status = "loading";
      await loadMe();
    },
    /** La próxima verificación no responde hasta soltarla. */
    holdVerify() {
      const gate = deferred();
      verifyGate = gate.promise;
      return gate;
    },
  };
}

const code = (cause: unknown) => (cause instanceof StudioApiError ? cause.code : cause);
const failure = (cause: unknown) => (cause instanceof MfaError ? cause.failure : cause);
const tick = () => new Promise((resolve) => setImmediate(resolve));
const paths = (world: World) => world.sent.map((line) => line.split(" ").slice(0, 2).join(" "));

describe("entrar al estudio", () => {
  it("sin verificación se entra como siempre: una petición, con su token y sin refrescos", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana"));
    assert.equal(app.state.status, "ready");
    assert.deepEqual(world.sent, [`GET /me ${world.stored?.token}`]);
    assert.deepEqual(await app.transport.request("/galleries"), { ok: "/galleries" });
    assert.equal(world.refreshes, 0);
    assert.equal(app.state.expired, false);
  });

  it("sin verificación, abrir la app con la sesión guardada entra directo", async () => {
    const world = makeWorld();
    await openApp(world).signIn(account("ana"));
    const reopened = openApp(world);
    await reopened.boot();
    assert.equal(reopened.state.status, "ready");
    assert.equal(world.refreshes, 0);
  });

  it("un 401 refresca la sesión y reintenta una vez", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana"));
    world.live.clear();
    assert.deepEqual(await app.transport.request("/galleries"), { ok: "/galleries" });
    assert.equal(world.refreshes, 1);
    assert.equal(app.state.status, "ready");
  });

  it("un 401 que el refresco no arregla cierra la sesión", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana"));
    world.live.clear();
    world.refreshRejected = true;
    await assert.rejects(app.transport.request("/galleries"), (cause) => code(cause) === "unauthorized");
    assert.equal(app.state.status, "signedOut");
    assert.equal(app.state.expired, true);
  });

  it("sin sesión no sale nada y se avisa para volver al inicio", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await assert.rejects(app.transport.request("/me"), (cause) => code(cause) === "unauthorized");
    assert.deepEqual(world.sent, []);
    assert.equal(app.state.status, "signedOut");
  });

  it("token vencido y sin red: «sin conexión», y la sesión se conserva", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana"));
    world.tokenExpired = true;
    world.authOnline = false;
    world.apiOnline = false;
    await assert.rejects(app.transport.request("/galleries"), (cause) => code(cause) === "offline");
    assert.equal(app.state.status, "ready");
    assert.equal(app.state.expired, false);
    assert.notEqual(world.stored, null);
  });

  it("un 401 cuyo refresco se queda sin red tampoco cierra la sesión", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana"));
    world.live.clear();
    world.authOnline = false;
    await assert.rejects(app.transport.request("/galleries"), (cause) => code(cause) === "offline");
    assert.equal(app.state.expired, false);
    assert.notEqual(world.stored, null);
  });
});

describe("entrar con verificación en dos pasos", () => {
  it("pide el código y con él entra; antes no sale ninguna otra petición", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana", [TOTP]));
    assert.equal(app.state.status, "mfa");
    await assert.rejects(app.transport.request("/galleries"), (cause) => code(cause) === "mfa_required");
    assert.deepEqual(paths(world), ["GET /me"]);

    await assert.rejects(app.flow.verify("000000"), (cause) => failure(cause) === "invalid");
    assert.equal(app.state.status, "mfa");

    await app.flow.verify("123456");
    assert.equal(app.state.status, "ready");
    assert.equal(world.stored?.aal, 2);
    assert.deepEqual(await app.transport.request("/galleries"), { ok: "/galleries" });
  });

  it("la app cerrada en el paso del código vuelve al inicio de sesión", async () => {
    const world = makeWorld();
    await openApp(world).signIn(account("ana", [TOTP]));
    const reopened = openApp(world);
    await reopened.boot();
    assert.equal(reopened.state.status, "signedOut");
    assert.equal(world.stored, null);
  });

  it("recuperar, cerrar la app, abrirla y seguir dentro", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana", [TOTP]));
    assert.equal(app.state.status, "mfa");

    await app.flow.recover(RECOVERY);
    assert.equal(app.state.status, "ready");
    assert.equal(app.state.recovered, 1);
    assert.equal(world.refreshes, 1, "refresca la sesión tras el canje");
    assert.deepEqual(world.stored?.factors, [], "la copia guardada ya no trae el factor");

    const reopened = openApp(world);
    await reopened.boot();
    assert.equal(reopened.state.status, "ready");
    assert.equal(reopened.state.expired, false);
  });

  it("si el refresco tras recuperar falla por la red, entra igual y al reabrir sigue dentro", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana", [TOTP]));
    world.authOnline = false;

    await app.flow.recover(RECOVERY);
    assert.equal(app.state.status, "ready");
    assert.deepEqual(world.stored?.factors, [TOTP], "la copia guardada quedó vieja");

    // Al abrir decide `/me`, no esa copia.
    const reopened = openApp(world);
    await reopened.boot();
    assert.equal(reopened.state.status, "ready");
    assert.equal(reopened.state.expired, false);
    assert.notEqual(world.stored, null);
  });

  it("verificación quitada en la web con el código en pantalla: entra y refresca", async () => {
    const world = makeWorld();
    const ana = account("ana", [TOTP]);
    const app = openApp(world);
    await app.signIn(ana);
    ana.factors = [];
    await app.flow.verify("654321");
    assert.equal(app.state.status, "ready");
    assert.equal(world.refreshes, 1);
    assert.deepEqual(world.stored?.factors, []);
  });

  it("volver durante la verificación: la sesión que llega tarde se retira", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana", [TOTP]));
    const gate = app.holdVerify();
    const verifying = app.flow.verify("123456");
    await tick();

    await app.flow.cancel();
    assert.equal(app.state.status, "signedOut");
    assert.equal(world.stored, null);

    gate.resolve();
    await verifying;
    await tick();
    assert.equal(world.stored, null, "la sesión aal2 tardía no queda guardada");
    assert.equal(app.state.status, "signedOut");
    assert.equal(app.state.expired, false, "quien tocó volver no ve «tu sesión venció»");
  });

  it("volver y entrar con otra cuenta: la respuesta de la primera no deja su sesión", async () => {
    const world = makeWorld();
    const ana = account("ana", [TOTP]);
    const bea = account("bea");
    const app = openApp(world);
    await app.signIn(ana);
    const gate = app.holdVerify();
    const verifyAna = app.flow.verify("123456");
    await tick();

    await app.flow.cancel();
    await app.signIn(bea);
    assert.equal(app.state.status, "ready");
    assert.equal(world.stored?.account, bea);

    // Auth-js escribe la sesión de Ana encima de la de Bea.
    gate.resolve();
    await verifyAna;
    await tick();
    assert.equal(world.stored, null, "nadie queda usando la sesión de Ana");
    assert.equal(app.state.status, "signedOut");
    assert.equal(app.state.expired, true);
  });

  it("un error tardío de la cuenta anterior no cierra la sesión nueva", async () => {
    const world = makeWorld();
    const bea = account("bea");
    const app = openApp(world);
    await app.signIn(account("ana", [TOTP]));
    const gate = app.holdVerify();
    const verifyAna = app.flow.verify("000000");
    await tick();
    await app.flow.cancel();
    await app.signIn(bea);

    gate.resolve();
    await verifyAna;
    await tick();
    assert.equal(app.state.status, "ready");
    assert.equal(app.state.expired, false);
    assert.equal(world.stored?.account, bea);
  });

  it("una verificación que no responde devuelve el control al vencer el tope", async () => {
    const world = makeWorld();
    const app = openApp(world, { timeoutMs: 20 });
    await app.signIn(account("ana", [TOTP]));
    const gate = app.holdVerify();
    await assert.rejects(app.flow.verify("123456"), (cause) => failure(cause) === "offline");
    assert.equal(app.state.status, "mfa");
    // Si al final responde bien y nadie se fue, entra.
    gate.resolve();
    await tick();
    await tick();
    assert.equal(app.state.status, "ready");
  });

  it("una petición en espera no sale si `/me` pide el segundo paso", async () => {
    const world = makeWorld();
    const app = openApp(world);
    // Una pantalla montada bajo la de carga pide antes del primer `/me`.
    const waiting = app.transport.request("/galleries");
    waiting.catch(() => {});
    await tick();
    assert.deepEqual(world.sent, []);

    await app.signIn(account("ana", [TOTP]));
    assert.equal(app.state.status, "mfa");
    await assert.rejects(waiting, (cause) => code(cause) === "mfa_required");
    assert.deepEqual(paths(world), ["GET /me"]);
  });

  it("un `mfa_required` de antes del código no expulsa a quien ya lo puso", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana", [TOTP]));

    // Una petición con el token `aal1` queda en el aire…
    const release = deferred();
    world.hold = release.promise;
    const slow = app.transport.request("/me");
    await tick();
    // …y mientras tanto se pone el código.
    await app.flow.verify("123456");
    assert.equal(app.state.status, "ready");

    release.resolve();
    // Se repite con el token vigente en vez de dar por mala la sesión.
    assert.deepEqual(await slow, { modules: { app: true } });
    assert.equal(app.state.status, "ready");
    assert.equal(app.state.expired, false);
    assert.equal(world.stored?.aal, 2);
  });

  it("tras verificar, otro `mfa_required` no vuelve a pedir el código", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana", [TOTP]));
    await app.flow.verify("123456");
    assert.equal(app.state.status, "ready");

    // La sesión deja de valer para el servidor.
    if (world.stored) world.stored.aal = 1;
    await assert.rejects(app.transport.request("/galleries"), (cause) => code(cause) === "mfa_required");
    assert.equal(app.state.status, "signedOut");
    assert.equal(app.state.expired, true);
  });

  it("si el servidor sigue pidiendo el código justo después de ponerlo, no hay bucle", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana", [TOTP]));
    world.verifiedAal = 1;
    await app.flow.verify("123456");
    assert.equal(app.state.status, "signedOut");
    assert.equal(app.state.expired, true);
  });

  it("quien entró sin verificación y luego la activa va al inicio, no al código", async () => {
    const world = makeWorld();
    const ana = account("ana");
    const app = openApp(world);
    await app.signIn(ana);
    ana.factors = [TOTP];
    await assert.rejects(app.transport.request("/galleries"), (cause) => code(cause) === "mfa_required");
    assert.equal(app.state.status, "signedOut");
    assert.equal(app.state.expired, true);
  });

  it("la sesión a medias que Auth ya no reconoce vuelve al inicio", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana", [TOTP]));
    world.stored = null;
    await app.flow.verify("123456");
    assert.equal(app.state.status, "signedOut");
    assert.equal(app.state.expired, true);
  });

  it("sin red al verificar: «sin conexión», sin perder el paso", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana", [TOTP]));
    world.authOnline = false;
    await assert.rejects(app.flow.verify("123456"), (cause) => failure(cause) === "offline");
    assert.equal(app.state.status, "mfa");
    assert.notEqual(world.stored, null);
  });

  it("solo un factor que no es TOTP: mensaje propio, sin expulsar", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana", [{ id: "p1", factor_type: "phone", status: "verified" }]));
    assert.equal(app.state.status, "mfa");
    await assert.rejects(app.flow.verify("123456"), (cause) => failure(cause) === "unsupported");
    assert.equal(app.state.status, "mfa");
    assert.equal(app.state.expired, false);
  });
});

describe("código de recuperación", () => {
  it("dos envíos seguidos son una sola petición", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana", [TOTP]));
    const first = app.flow.recover(RECOVERY);
    const second = app.flow.recover(RECOVERY);
    assert.equal(first, second);
    await Promise.all([first, second]);
    assert.equal(paths(world).filter((line) => line === "POST /mfa/recover").length, 1);
    assert.equal(app.state.recovered, 1);
    assert.equal(app.state.status, "ready");
  });

  it("reintenta una vez tras un 401 con la sesión refrescada", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana", [TOTP]));
    // El reloj del teléfono cree vigente un token que el servidor ya no acepta.
    world.live.clear();
    await app.flow.recover(RECOVERY);
    assert.equal(paths(world).filter((line) => line === "POST /mfa/recover").length, 2);
    assert.equal(app.state.status, "ready");
  });

  it("token vencido y sin red: «sin conexión», sin cerrar la sesión", async () => {
    const world = makeWorld();
    const app = openApp(world);
    await app.signIn(account("ana", [TOTP]));
    world.tokenExpired = true;
    world.authOnline = false;
    world.apiOnline = false;
    await assert.rejects(app.flow.recover(RECOVERY), (cause) => failure(cause) === "offline");
    assert.equal(app.state.status, "mfa");
    assert.equal(app.state.expired, false);
    assert.notEqual(world.stored, null);
  });

  it("servidor sin la ruta: aviso propio, sin bucle ni cierre", async () => {
    const world = makeWorld();
    world.recoverRoute = false;
    const app = openApp(world);
    await app.signIn(account("ana", [TOTP]));
    await assert.rejects(app.flow.recover(RECOVERY), (cause) => failure(cause) === "unavailable");
    assert.equal(app.state.status, "mfa");
    assert.equal(app.state.recovered, 0);
  });

  it("volver con el canje en curso: se avisa igual de que la verificación quedó desactivada", async () => {
    const world = makeWorld();
    const ana = account("ana", [TOTP]);
    const app = openApp(world);
    await app.signIn(ana);
    const release = deferred();
    world.hold = release.promise;
    const recovering = app.flow.recover(RECOVERY);
    await tick();
    await app.flow.cancel();
    release.resolve();
    await recovering;
    assert.deepEqual(ana.factors, []);
    assert.equal(app.state.recovered, 1);
    assert.equal(app.state.status, "signedOut");
  });
});
