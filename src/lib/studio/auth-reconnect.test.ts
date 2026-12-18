import assert from "node:assert/strict";
import { test } from "node:test";
import { createClient } from "@supabase/supabase-js";

for (const failure of ["offline", "server"] as const) {
  test(`reconnect clears only the transport cooldown (${failure})`, async ({ mock }) => {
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
            // Simulate a dropped request that took up the SDK's retry window.
            now += 30_000;
            if (failure === "offline") throw new TypeError("Network request failed");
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
    assert.ok((await auth.getSession()).error);

    assert.ok((await auth.getSession()).error);
    assert.equal(requests, 1);
    assert.equal(JSON.parse(storage.get(storageKey) ?? "{}").refresh_token, "old-refresh-token");

    auth.notifyNetworkRestored();
    const result = await auth.getSession();
    if (failure === "offline") {
      assert.equal(result.error, null);
      assert.equal(result.data.session?.access_token, "new-access-token");
      assert.equal(requests, 2);
    } else {
      assert.equal(result.error?.status, 503);
      assert.equal(requests, 1);
    }
  });
}
