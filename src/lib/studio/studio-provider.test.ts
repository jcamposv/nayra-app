import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { StudioResumeEvent } from "./privacy-view.tsx";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { device } from "../../../scripts/test/studio-runtime.ts";
import { refreshClient } from "../../../scripts/test/refresh-client.ts";

const { StudioProvider, useStudio } = await import("./studio-context.tsx");

for (const failure of ["offline", "server", "invalid", "disconnect"] as const) {
  test(`first connection during expired session load: ${failure}`, async (context) => {
    const { client, started, release, requests, storage, storageKey } =
      refreshClient(context, failure === "disconnect" ? "offline" : failure, true, true);
    device.client = client;
    const profile = context.mock.method(globalThis, "fetch", async () =>
      Response.json({ modules: { app: true }, user: { id: "photographer" } }));
    let state!: ReturnType<typeof useStudio>;
    function ReadState() {
      state = useStudio();
      return null;
    }
    let root!: ReactTestRenderer;
    await act(async () => {
      root = create(createElement(StudioProvider, null, createElement(ReadState)));
    });
    try {
      await started.promise;
      assert.equal(state.status, "loading");
      await act(async () => {
        device.network({ isConnected: true });
        device.network({ isConnected: true });
        if (failure === "disconnect") device.network({ isConnected: false });
        release.resolve();
      });
      if (failure !== "disconnect") device.network({ isConnected: true });
      assert.equal(requests(), failure === "offline" ? 2 : 1);
      assert.equal(profile.mock.callCount(), failure === "offline" ? 1 : 0);
      assert.equal(storage.has(storageKey), failure !== "invalid");
      assert.equal(state.status, failure === "offline" ? "ready" : failure === "invalid" ? "signedOut" : "error");
      if (failure === "server") assert.equal((await client.auth.getSession()).error?.status, 503);
    } finally {
      await act(async () => root.unmount());
      await client.auth.stopAutoRefresh();
    }
  });
}

const { createStudioTransport } = await import("../../api/studio-transport.ts");
const { useRetryOnRecovery } = await import("./use-resource.ts");
const { StudioApiError } = await import("../../api/studio.ts");
const { StudioRouteProvider, StudioRecoveryActive } = await import("./studio-route.tsx");
const { useBiometricLock } = await import("./use-biometric-lock.ts");
const offline = new StudioApiError("offline", 0);

function loadedStudio(context: TestContext, failure: "offline" | "invalid" = "offline") {
  const { client, storage, storageKey } = refreshClient(context, failure, false);
  storage.set(storageKey, JSON.stringify({
    ...JSON.parse(storage.get(storageKey)!),
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  }));
  device.client = client;
  const profile = context.mock.method(globalThis, "fetch", async () =>
    Response.json({ modules: { app: true }, user: { id: "photographer" } }));
  return { client, profile, storage, storageKey };
}

test("reconnection with a loaded profile retries only the offline page once", async (context) => {
  const { client, profile } = loadedStudio(context);
  const wrongPage = context.mock.fn();
  const refresh = context.mock.fn();
  const more = context.mock.fn();
  function Lists() {
    useRetryOnRecovery(null, wrongPage);
    useRetryOnRecovery(new StudioApiError("server_error", 503), wrongPage);
    useRetryOnRecovery(offline, refresh);
    useRetryOnRecovery(null, wrongPage, offline, more);
    return null;
  }
  function Studio() {
    return useStudio().status === "ready"
      ? createElement(StudioRecoveryActive.Provider, { value: true }, createElement(Lists))
      : null;
  }
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(StudioProvider, null, createElement(Studio)));
  });
  try {
    await act(async () => device.network({ isConnected: false }));
    await act(async () => device.network({ isConnected: true }));
    await act(async () => device.network({ isConnected: true }));
    assert.equal(profile.mock.callCount(), 1);
    assert.equal(wrongPage.mock.callCount(), 0);
    assert.equal(refresh.mock.callCount(), 1);
    assert.equal(more.mock.callCount(), 1);
  } finally {
    await act(async () => root.unmount());
    await client.auth.stopAutoRefresh();
  }
});

test("pending recovery belongs to the foreground, unlocked studio session", async (context) => {
  const { client } = loadedStudio(context);
  const refresh = context.mock.fn();
  let lock!: ReturnType<typeof useBiometricLock>;
  let session!: ReturnType<typeof useStudio>;
  function List() {
    useRetryOnRecovery(offline, refresh);
    return null;
  }
  function Studio() {
    session = useStudio();
    lock = useBiometricLock(session.status === "ready", session.sessionCurrent);
    return createElement(StudioRecoveryActive.Provider, { value: lock.canRecover },
      session.status === "ready" ? createElement(List) : null);
  }
  const tree = () => createElement(StudioProvider, null,
    createElement(StudioRouteProvider, null, createElement(Studio)));
  const resume = (cycle: number, awayMs: number) =>
    lock.onResume({ nativeEvent: { cycle, awayMs } } as StudioResumeEvent);
  const reconnect = async () => {
    await act(async () => {
      device.network({ isConnected: false });
      device.network({ isConnected: true });
    });
  };
  let root!: ReactTestRenderer;
  await act(async () => { root = create(tree()); });
  try {
    await reconnect();
    assert.equal(refresh.mock.callCount(), 0);
    await act(async () => lock.unlock());
    assert.equal(refresh.mock.callCount(), 1);
    device.path = "/access";
    await act(async () => root.update(tree()));
    await reconnect();
    await act(async () => device.appState("background"));
    await act(async () => device.appState("active"));
    device.path = "/studio/settings";
    await act(async () => root.update(tree()));
    assert.equal(refresh.mock.callCount(), 1);
    await act(async () => lock.unlock());
    assert.equal(refresh.mock.callCount(), 2);
    await act(async () => device.appState("background"));
    await reconnect();
    await act(async () => device.appState("active"));
    assert.equal(refresh.mock.callCount(), 2);
    await act(async () => resume(1, 65_000));
    assert.equal(refresh.mock.callCount(), 2);
    await act(async () => lock.unlock());
    assert.equal(refresh.mock.callCount(), 3);
    await act(async () => device.appState("background"));
    await reconnect();
    const push = Promise.withResolvers<void>();
    context.mock.method(device, "unregister", () => push.promise);
    let leaving!: Promise<void>;
    await act(async () => {
      leaving = session.signOut();
      device.appState("active");
      resume(2, 10_000);
    });
    assert.equal(session.status, "ready");
    assert.equal(session.sessionCurrent(), false);
    await reconnect();
    await act(async () => {
      push.resolve();
      await leaving;
    });
    assert.equal(refresh.mock.callCount(), 3);
    assert.equal(session.recovery, null);
    assert.equal(session.sessionCurrent(), false);
  } finally {
    await act(async () => root.unmount());
    await client.auth.stopAutoRefresh();
  }
});

test("la cuenta sin plan se desbloquea sola al volver a la app, sin perder la sesión", async (context) => {
  const { client } = loadedStudio(context);
  let paid = false;
  context.mock.method(globalThis, "fetch", async () => Response.json({
    modules: { app: paid },
    plan: paid ? { id: "starter" } : { id: "free", appLockReason: "trial_ended" },
    user: { id: "photographer" },
  }));
  let state!: ReturnType<typeof useStudio>;
  function ReadState() {
    state = useStudio();
    return null;
  }
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(StudioProvider, null, createElement(ReadState)));
  });
  try {
    await act(async () => { await client.auth.getSession(); });
    assert.equal(state.status, "plan");
    assert.equal(state.me?.plan.appLockReason, "trial_ended");

    paid = true;
    await act(async () => device.appState("active"));
    assert.equal(state.status, "ready");
    assert.equal((await client.auth.getSession()).data.session !== null, true);
  } finally {
    await act(async () => root.unmount());
    await client.auth.stopAutoRefresh();
  }
});

test("«Comprobar acceso» pide el perfil sin quitar la pantalla y dice si sigue bloqueada", async (context) => {
  const { client } = loadedStudio(context);
  let paid = false;
  let offline = false;
  const request = context.mock.method(globalThis, "fetch", async () => {
    if (offline) throw new TypeError("Network request failed");
    return Response.json({ modules: { app: paid }, user: { id: "photographer" } });
  });
  let state!: ReturnType<typeof useStudio>;
  const seen: string[] = [];
  function ReadState() {
    state = useStudio();
    seen.push(state.status);
    return null;
  }
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(StudioProvider, null, createElement(ReadState)));
  });
  try {
    await act(async () => { await client.auth.getSession(); });
    assert.equal(state.status, "plan");
    seen.length = 0;

    // Dos a la vez comparten un solo `/me` y la misma respuesta.
    const calls = request.mock.callCount();
    await act(async () => {
      assert.deepEqual(await Promise.all([state.recheckPlan(), state.recheckPlan()]), [true, true]);
    });
    assert.equal(request.mock.callCount(), calls + 1);
    assert.deepEqual(new Set(seen), new Set(["plan"]));

    offline = true;
    await act(async () => assert.equal(await state.recheckPlan(), false));
    assert.equal(state.status, "error");
    offline = false;
    await act(async () => device.appState("active"));
    assert.equal(state.status, "plan");

    paid = true;
    await act(async () => assert.equal(await state.recheckPlan(), false));
    assert.equal(state.status, "ready");
  } finally {
    await act(async () => root.unmount());
    await client.auth.stopAutoRefresh();
  }
});

test("desde la pantalla de error sin conexión, cerrar sesión borra la sesión", async (context) => {
  const { client, profile } = loadedStudio(context);
  profile.mock.mockImplementation(async () => { throw new TypeError("Network request failed"); });
  let state!: ReturnType<typeof useStudio>;
  function ReadState() {
    state = useStudio();
    return null;
  }
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(StudioProvider, null, createElement(ReadState)));
  });
  try {
    await act(async () => { await client.auth.getSession(); });
    assert.equal(state.status, "error");
    await act(async () => { await state.signOut(); });
    assert.equal(state.status, "signedOut");
    assert.equal((await client.auth.getSession()).data.session, null);
  } finally {
    await act(async () => root.unmount());
    await client.auth.stopAutoRefresh();
  }
});

test("un `/me` que responde después de cerrar sesión no devuelve a la cuenta", async (context) => {
  const { client, profile } = loadedStudio(context);
  profile.mock.mockImplementation(async () =>
    Response.json({ modules: { app: false }, user: { id: "photographer" } }));
  let state!: ReturnType<typeof useStudio>;
  function ReadState() {
    state = useStudio();
    return null;
  }
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(StudioProvider, null, createElement(ReadState)));
  });
  try {
    await act(async () => { await client.auth.getSession(); });
    assert.equal(state.status, "plan");
    const answer = Promise.withResolvers<Response>();
    profile.mock.mockImplementation(() => answer.promise);
    let checked!: Promise<boolean>;
    await act(async () => { checked = state.recheckPlan(); });
    await act(async () => { await state.signOut(); });
    await act(async () => {
      answer.resolve(Response.json({ modules: { app: true }, user: { id: "photographer" } }));
      assert.equal(await checked, false);
    });
    assert.equal(state.status, "signedOut");
    assert.equal(state.me, null);
  } finally {
    await act(async () => root.unmount());
    await client.auth.stopAutoRefresh();
  }
});

test("un `plan_required` del propio `/me` cuenta como sin acceso", async (context) => {
  const { client, profile } = loadedStudio(context);
  profile.mock.mockImplementation(async () =>
    Response.json({ error: "plan_required" }, { status: 403 }));
  let state!: ReturnType<typeof useStudio>;
  function ReadState() {
    state = useStudio();
    return null;
  }
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(StudioProvider, null, createElement(ReadState)));
  });
  try {
    await act(async () => { await client.auth.getSession(); });
    assert.equal(state.status, "plan");
    await act(async () => assert.equal(await state.recheckPlan(), true));
    assert.equal(state.status, "plan");
  } finally {
    await act(async () => root.unmount());
    await client.auth.stopAutoRefresh();
  }
});

const lockedProfile = () => Response.json({ modules: { app: false }, user: { id: "photographer" } });
const unauthorized = () => Response.json({ error: "unauthorized" }, { status: 401 });

async function mountStudio() {
  const view = { state: null as unknown as ReturnType<typeof useStudio>, close: async () => {} };
  function ReadState() {
    view.state = useStudio();
    return null;
  }
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(StudioProvider, null, createElement(ReadState)));
  });
  view.close = () => act(async () => root.unmount());
  return view;
}

/** Pantalla del plan con un `/me` en el aire, que se responde a mano. */
async function lateCheck(context: TestContext) {
  const studio = loadedStudio(context);
  studio.profile.mock.mockImplementation(async () => lockedProfile());
  const view = await mountStudio();
  await act(async () => { await studio.client.auth.getSession(); });
  assert.equal(view.state.status, "plan");
  const answer = Promise.withResolvers<Response>();
  studio.profile.mock.mockImplementationOnce(() => answer.promise);
  let checked!: Promise<boolean>;
  await act(async () => { checked = view.state.recheckPlan(); });
  const respond = (response: Response) => act(async () => {
    answer.resolve(response);
    await checked;
  });
  return { ...studio, view, respond };
}

test("un 401 que llega después de cerrar sesión deja el inicio de sesión limpio", async (context) => {
  const { client, view, respond } = await lateCheck(context);
  try {
    await act(async () => { await view.state.signOut(); });
    await respond(unauthorized());
    assert.equal(view.state.status, "signedOut");
    assert.equal(view.state.expired, false);
  } finally {
    await view.close();
    await client.auth.stopAutoRefresh();
  }
});

test("un 401 de la sesión anterior no expulsa a la cuenta que entró después", async (context) => {
  const { client, view, respond, profile, storage, storageKey } = await lateCheck(context);
  context.mock.method(client.auth, "signInWithPassword", async () => {
    storage.set(storageKey, JSON.stringify({
      access_token: "other-access-token",
      refresh_token: "other-refresh-token",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: "other" },
    }));
    return { data: { user: { id: "other" } }, error: null };
  });
  try {
    await act(async () => { await view.state.signOut(); });
    profile.mock.mockImplementation(async () =>
      Response.json({ modules: { app: true }, user: { id: "other" } }));
    await act(async () => { await view.state.signIn("other@example.test", "secret"); });
    await respond(unauthorized());
    assert.equal(view.state.status, "ready");
    assert.equal(view.state.expired, false);
    assert.equal((await client.auth.getSession()).data.session?.access_token, "other-access-token");
  } finally {
    await view.close();
    await client.auth.stopAutoRefresh();
  }
});

test("un 401 de la sesión vigente sigue avisando de que venció", async (context) => {
  const { client, profile } = loadedStudio(context, "invalid");
  profile.mock.mockImplementation(async () => lockedProfile());
  const view = await mountStudio();
  try {
    await act(async () => { await client.auth.getSession(); });
    assert.equal(view.state.status, "plan");
    profile.mock.mockImplementation(async () => unauthorized());
    await act(async () => { await view.state.recheckPlan(); });
    assert.equal(view.state.status, "signedOut");
    assert.equal(view.state.expired, true);
  } finally {
    await view.close();
    await client.auth.stopAutoRefresh();
  }
});

test("ni lo que quedó en camino ni el borrado del token al salir avisan", async () => {
  let notified = 0;
  let token: string | null = "token";
  const transport = createStudioTransport({
    base: "https://api.test",
    token: async () => ({ token, user: "ana" }),
    fetch: async () => unauthorized(),
  });
  transport.setHandlers({
    onUnauthorized: () => { notified += 1; },
    onBlocked: () => {},
    onPlanRequired: () => {},
    onMfaRequired: () => {},
  });
  await assert.rejects(transport.request("/devices", { method: "DELETE" }), { code: "unauthorized" });
  const late = transport.request("/me");
  transport.endSession();
  token = null;
  await assert.rejects(late, { code: "unauthorized" });
  assert.equal(notified, 0);
  await assert.rejects(transport.request("/me"), { code: "unauthorized" });
  assert.equal(notified, 1);
});

/** `signInWithPassword` de mentira: deja guardada la sesión de `id`. */
function signInAs(context: TestContext, studio: ReturnType<typeof loadedStudio>, id: string) {
  context.mock.method(studio.client.auth, "signInWithPassword", async () => {
    studio.storage.set(studio.storageKey, JSON.stringify({
      access_token: `${id}-new-access-token`,
      refresh_token: `${id}-new-refresh-token`,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id },
    }));
    return { data: { user: { id } }, error: null };
  });
}

// `DELETE /devices` no tiene tope, y auth-js borra la sesión local antes de
// llamar a `/logout`: las dos esperas dejan la salida a medias.
for (const held of ["el borrado del token", "el cierre en Supabase"] as const) {
  for (const answered of ["después de salir", "durante la salida"] as const) {
    test(`un \`/me\` pedido mientras espera ${held}, con 401 ${answered}, no avisa`, async (context) => {
      const { client, profile } = loadedStudio(context);
      profile.mock.mockImplementation(async () => lockedProfile());
      const view = await mountStudio();
      try {
        await act(async () => { await client.auth.getSession(); });
        const gate = Promise.withResolvers<void>();
        if (held === "el borrado del token") {
          context.mock.method(device, "unregister", () => gate.promise);
        } else {
          const signOut = client.auth.signOut.bind(client.auth);
          context.mock.method(client.auth, "signOut", async (options: { scope: "local" }) => {
            const result = await signOut(options);
            await gate.promise;
            return result;
          });
        }
        const answer = Promise.withResolvers<Response>();
        profile.mock.mockImplementation(() => answer.promise);
        let leaving!: Promise<void>;
        let checked!: Promise<boolean>;
        await act(async () => { leaving = view.state.signOut(); });
        await act(async () => { checked = view.state.recheckPlan(); });
        const finish = () => act(async () => { gate.resolve(); await leaving; });
        const respond = () => act(async () => { answer.resolve(unauthorized()); await checked; });
        if (answered === "después de salir") {
          await finish();
          await respond();
        } else {
          await respond();
          await finish();
        }
        assert.equal(view.state.status, "signedOut");
        assert.equal(view.state.expired, false);
      } finally {
        await view.close();
        await client.auth.stopAutoRefresh();
      }
    });
  }
}

test("el 401 viejo no afecta a la misma cuenta que volvió a entrar", async (context) => {
  const studio = await lateCheck(context);
  const { client, view, respond, profile } = studio;
  signInAs(context, studio, "photographer");
  try {
    await act(async () => { await view.state.signOut(); });
    profile.mock.mockImplementation(async () =>
      Response.json({ modules: { app: true }, user: { id: "photographer" } }));
    await act(async () => { await view.state.signIn("photographer@example.test", "secret"); });
    // El reintento del `/me` viejo, ya con el token nuevo, también da 401.
    profile.mock.mockImplementation(async () => unauthorized());
    await respond(unauthorized());
    assert.equal(view.state.status, "ready");
    assert.equal(view.state.expired, false);
    assert.equal((await client.auth.getSession()).data.session?.user.id, "photographer");
  } finally {
    await view.close();
    await client.auth.stopAutoRefresh();
  }
});

test("volver desde el segundo paso calla el 401 de lo que quedó en camino", async (context) => {
  const studio = loadedStudio(context);
  const { client, profile } = studio;
  const view = await mountStudio();
  signInAs(context, studio, "photographer");
  try {
    await act(async () => { await client.auth.getSession(); });
    profile.mock.mockImplementation(async () =>
      Response.json({ error: "mfa_required" }, { status: 403 }));
    await act(async () => { await view.state.signIn("photographer@example.test", "secret"); });
    assert.equal(view.state.status, "mfa");
    const answer = Promise.withResolvers<Response>();
    profile.mock.mockImplementationOnce(() => answer.promise);
    let checked!: Promise<boolean>;
    await act(async () => { checked = view.state.recheckPlan(); });
    await act(async () => { await view.state.cancelMfa(); });
    await act(async () => { answer.resolve(unauthorized()); await checked; });
    assert.equal(view.state.status, "signedOut");
    assert.equal(view.state.expired, false);
  } finally {
    await view.close();
    await client.auth.stopAutoRefresh();
  }
});

test("después de salir y volver a entrar, una sesión que vence sí se avisa", async (context) => {
  const studio = loadedStudio(context);
  const { client, profile } = studio;
  const view = await mountStudio();
  signInAs(context, studio, "photographer");
  try {
    await act(async () => { await client.auth.getSession(); });
    await act(async () => { await view.state.signOut(); });
    await act(async () => { await view.state.signIn("photographer@example.test", "secret"); });
    assert.equal(view.state.status, "ready");
    profile.mock.mockImplementation(async () => unauthorized());
    await act(async () => { await view.state.recheckPlan(); });
    assert.equal(view.state.status, "signedOut");
    assert.equal(view.state.expired, true);
  } finally {
    await view.close();
    await client.auth.stopAutoRefresh();
  }
});

/** Cada llamada a `auth.signOut` borra la sesión local y queda esperando `/logout`. */
function holdLogout(context: TestContext, client: ReturnType<typeof loadedStudio>["client"]) {
  const gate = Promise.withResolvers<void>();
  const signOut = client.auth.signOut.bind(client.auth);
  context.mock.method(client.auth, "signOut", async (options: { scope: "local" }) => {
    const result = await signOut(options);
    await gate.promise;
    return result;
  });
  return gate;
}

const profileOf = (id: string) => async () =>
  Response.json({ modules: { app: true }, user: { id } });

/** Cierra sesión con `/logout` en el aire y entra otra cuenta. */
async function enterWhileLeaving(context: TestContext) {
  const studio = loadedStudio(context);
  const { client, profile } = studio;
  const view = await mountStudio();
  signInAs(context, studio, "other");
  await act(async () => { await client.auth.getSession(); });
  const gate = holdLogout(context, client);
  let leaving!: Promise<void>;
  await act(async () => { leaving = view.state.signOut(); });
  assert.equal(view.state.status, "signedOut");
  profile.mock.mockImplementation(profileOf("other"));
  await act(async () => { await view.state.signIn("other@example.test", "secret"); });
  assert.equal(view.state.status, "ready");
  const modes = context.mock.method(device, "setMode");
  const finish = () => act(async () => { gate.resolve(); await leaving; });
  return { ...studio, view, finish, modes };
}

test("un cierre viejo no echa a quien ya volvió a entrar", async (context) => {
  const { client, view, finish, modes } = await enterWhileLeaving(context);
  try {
    await finish();
    assert.equal(view.state.status, "ready");
    assert.equal(view.state.me?.user.id, "other");
    assert.equal((await client.auth.getSession()).data.session?.user.id, "other");
    assert.equal(modes.mock.callCount(), 0);
  } finally {
    await view.close();
    await client.auth.stopAutoRefresh();
  }
});

test("un cierre viejo no calla el vencimiento de la sesión nueva", async (context) => {
  const { client, profile, view, finish } = await enterWhileLeaving(context);
  try {
    profile.mock.mockImplementation(async () => unauthorized());
    await act(async () => { await view.state.recheckPlan(); });
    await finish();
    assert.equal(view.state.status, "signedOut");
    assert.equal(view.state.expired, true);
  } finally {
    await view.close();
    await client.auth.stopAutoRefresh();
  }
});

test("un cierre viejo no calla lo que la sesión nueva tiene en camino", async (context) => {
  const { client, profile, view, finish } = await enterWhileLeaving(context);
  try {
    const answer = Promise.withResolvers<Response>();
    profile.mock.mockImplementation(async () => unauthorized());
    profile.mock.mockImplementationOnce(() => answer.promise);
    let checked!: Promise<boolean>;
    await act(async () => { checked = view.state.recheckPlan(); });
    await finish();
    await act(async () => { answer.resolve(unauthorized()); await checked; });
    assert.equal(view.state.status, "signedOut");
    assert.equal(view.state.expired, true);
  } finally {
    await view.close();
    await client.auth.stopAutoRefresh();
  }
});

test("si se entra mientras se borra el token, el cierre viejo no cierra la sesión nueva", async (context) => {
  const studio = loadedStudio(context);
  const { client, profile } = studio;
  const view = await mountStudio();
  signInAs(context, studio, "other");
  try {
    await act(async () => { await client.auth.getSession(); });
    const gate = Promise.withResolvers<void>();
    context.mock.method(device, "unregister", () => gate.promise);
    let leaving!: Promise<void>;
    await act(async () => { leaving = view.state.signOut(); });
    profile.mock.mockImplementation(profileOf("other"));
    await act(async () => { await view.state.signIn("other@example.test", "secret"); });
    await act(async () => { gate.resolve(); await leaving; });
    assert.equal(view.state.status, "ready");
    assert.equal((await client.auth.getSession()).data.session?.user.id, "other");
  } finally {
    await view.close();
    await client.auth.stopAutoRefresh();
  }
});

test("con dos cierres seguidos, el primero en terminar no deja al segundo sin guarda", async (context) => {
  const { client, profile } = loadedStudio(context);
  const view = await mountStudio();
  try {
    await act(async () => { await client.auth.getSession(); });
    const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    let taps = 0;
    context.mock.method(device, "unregister", () => gates[taps++].promise);
    let first!: Promise<void>;
    let second!: Promise<void>;
    await act(async () => { first = view.state.signOut(); });
    await act(async () => { second = view.state.signOut(); });
    await act(async () => { gates[0].resolve(); await first; });
    profile.mock.mockImplementation(async () => unauthorized());
    await act(async () => { await view.state.recheckPlan(); });
    assert.equal(view.state.expired, false);
    await act(async () => { gates[1].resolve(); await second; });
    assert.equal(view.state.status, "signedOut");
    assert.equal(view.state.expired, false);
    assert.equal((await client.auth.getSession()).data.session, null);
  } finally {
    await view.close();
    await client.auth.stopAutoRefresh();
  }
});
