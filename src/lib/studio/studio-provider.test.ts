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

const { useRetryOnRecovery } = await import("./use-resource.ts");
const { StudioApiError } = await import("../../api/studio.ts");
const { StudioRouteProvider, StudioRecoveryActive } = await import("./studio-route.tsx");
const { useBiometricLock } = await import("./use-biometric-lock.ts");
const offline = new StudioApiError("offline", 0);

function loadedStudio(context: TestContext) {
  const { client, storage, storageKey } = refreshClient(context, "offline", false);
  storage.set(storageKey, JSON.stringify({
    ...JSON.parse(storage.get(storageKey)!),
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  }));
  device.client = client;
  const profile = context.mock.method(globalThis, "fetch", async () =>
    Response.json({ modules: { app: true }, user: { id: "photographer" } }));
  return { client, profile };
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
