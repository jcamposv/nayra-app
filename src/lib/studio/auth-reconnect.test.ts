import assert from "node:assert/strict";
import { test } from "node:test";
import { createClient } from "@supabase/supabase-js";

for (const [failure, late] of [
  ["offline", false], ["server", false],
  ["offline", true], ["server", true], ["invalid", true],
] as const) {
  test(`reconnect ${late ? "before" : "after"} refresh failure (${failure})`, async ({ mock }) => {
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let now = Date.now();
    mock.method(Date, "now", () => now);
    const storageKey = "studio-test";
    const storedSession = {
      access_token: "old-access-token",
      refresh_token: "old-refresh-token",
      expires_at: Math.floor(now / 1_000) - 1,
      user: { id: "photographer" },
    };
    const storage = new Map([[storageKey, JSON.stringify(storedSession)]]);
    let requests = 0;
    const { auth } = createClient("https://auth.example.test", "anon", {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey,
        storage: {
          getItem: (key) => storage.get(key) ?? null,
          setItem: (key, value) => { storage.set(key, value); },
          removeItem: (key) => { storage.delete(key); },
        },
      },
      global: {
        fetch: async () => {
          requests += 1;
          if (requests === 1) {
            started.resolve();
            if (late) await release.promise;
            // Simulate a dropped request that took up the SDK's retry window.
            now += 30_000;
            if (failure === "offline") throw new TypeError("Network request failed");
            if (failure === "invalid") {
              return Response.json({ error: "invalid_grant", message: "Invalid refresh token" }, { status: 400 });
            }
            return new Response("Service unavailable", { status: 503 });
          }
          return Response.json({
            access_token: "new-access-token",
            refresh_token: "new-refresh-token",
            expires_in: 3_600,
            token_type: "bearer",
            user: storedSession.user,
          });
        },
      },
    });

    // auth-js logs failed fetches even when it returns the expected retryable error.
    mock.method(console, "error", () => {});
    mock.method(console, "warn", () => {});
    const first = auth.getSession();
    if (late) {
      await started.promise;
      auth.notifyNetworkRestored();
      release.resolve();
    }
    const { error } = await first;
    assert.equal(error?.status, failure === "offline" ? 0 : failure === "server" ? 503 : 400);
    if (!late) {
      assert.ok((await auth.getSession()).error);
      assert.equal(requests, 1);
      assert.equal(JSON.parse(storage.get(storageKey) ?? "{}").refresh_token, "old-refresh-token");
    }
    if (!late || failure === "invalid") auth.notifyNetworkRestored();

    const results = await Promise.all([auth.getSession(), auth.getSession()]);
    for (const result of results) {
      if (failure === "offline") {
        assert.equal(result.error, null);
        assert.equal(result.data.session?.access_token, "new-access-token");
      } else if (failure === "server") {
        assert.equal(result.error?.status, 503);
        assert.equal(result.data.session, null);
      } else {
        assert.equal(storage.has(storageKey), false);
        assert.equal(result.data.session, null);
      }
    }
    assert.equal(requests, failure === "offline" ? 2 : 1);
  });
}
