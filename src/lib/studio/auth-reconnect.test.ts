import assert from "node:assert/strict";
import { test } from "node:test";
import { refreshClient } from "../../../scripts/test/refresh-client.ts";

for (const [failure, late] of [
  ["offline", false], ["server", false],
  ["offline", true], ["server", true], ["invalid", true],
] as const) {
  test(`reconnect ${late ? "before" : "after"} refresh failure (${failure})`, async (context) => {
    const { client: { auth }, started, release, requests, storage, storageKey } = refreshClient(context, failure, late);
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
      assert.equal(requests(), 1);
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
    assert.equal(requests(), failure === "offline" ? 2 : 1);
  });
}
