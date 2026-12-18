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
