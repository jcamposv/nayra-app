import assert from "node:assert/strict";
import { test } from "node:test";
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

test("reconnection with a loaded profile retries only the offline page once", async (context) => {
  const { client, storage, storageKey } = refreshClient(context, "offline", false);
  storage.set(storageKey, JSON.stringify({
    ...JSON.parse(storage.get(storageKey)!),
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  }));
  device.client = client;
  const profile = context.mock.method(globalThis, "fetch", async () =>
    Response.json({ modules: { app: true }, user: { id: "photographer" } }));
  const { useRetryOnRecovery } = await import("./use-resource.ts");
  const { StudioApiError } = await import("../../api/studio.ts");
  const offline = new StudioApiError("offline", 0);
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
    return useStudio().status === "ready" ? createElement(Lists) : null;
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
