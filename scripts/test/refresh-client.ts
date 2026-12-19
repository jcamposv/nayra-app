import type { TestContext } from "node:test";
import { createClient } from "@supabase/supabase-js";

export function refreshClient({ mock }: TestContext, failure: "offline" | "server" | "invalid", late: boolean, autoRefreshToken = false) {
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
  const client = createClient("https://auth.example.test", "anon", {
    auth: {
      autoRefreshToken,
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
  return { client, started, release, requests: () => requests, storage, storageKey };
}
