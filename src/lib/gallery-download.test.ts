import assert from "node:assert/strict";
import { test } from "node:test";

import { runSaveBatch, signedPhotoLink } from "./gallery-download.ts";

test("uses only the current signed link for the authorized photo", () => {
  const photo = { name: "one.jpg", photoId: "one", url: "https://example.test/old" };
  const fresh = { ...photo, url: "https://example.test/new" };
  assert.equal(signedPhotoLink(new Map([[photo.name, fresh]]), photo), fresh);
  assert.equal(signedPhotoLink(new Map(), photo), undefined);
  assert.equal(signedPhotoLink(new Map([[photo.name, { ...fresh, url: "" }]]), photo), undefined);
  assert.equal(signedPhotoLink(new Map([[photo.name, { ...fresh, photoId: "two" }]]), photo), undefined);
  assert.equal(
    signedPhotoLink(new Map([[photo.name, { ...fresh, code: "02" }]]), { ...photo, code: "01" }),
    undefined,
  );
});

test("resolves older server responses with names and no photo IDs", () => {
  const photo = { name: "one.jpg", url: "https://example.test/signed" };
  assert.equal(signedPhotoLink(new Map([[photo.name, photo]]), photo), photo);
});

test("retries only failures and keeps the saved count across retries", async () => {
  const { signal } = new AbortController();
  const progress: number[] = [];
  const first = await runSaveBatch(
    ["a", "b", "c"],
    async (photo) => photo === "a" ? "saved" : "failed",
    signal,
    (done) => progress.push(done),
  );
  assert.deepEqual(progress, [1, 2, 3]);
  assert.deepEqual(first, { kind: "done", saved: 1, failed: ["b", "c"], total: 3 });

  const tried: string[] = [];
  progress.length = 0;
  const second = await runSaveBatch(first.failed, async (photo) => {
    tried.push(photo);
    return photo === "b" ? "saved" : "failed";
  }, signal, (done) => progress.push(done), first);
  assert.deepEqual(tried, ["b", "c"]);
  assert.deepEqual(progress, [1, 2]);
  assert.deepEqual(second, { kind: "done", saved: 2, failed: ["c"], total: 3 });

  const third = await runSaveBatch(second.failed, async () => "saved", signal, () => {}, second);
  assert.deepEqual(third, { kind: "done", saved: 3, failed: [], total: 3 });
});

test("keeps known failures if a retry stops before processing all of them", async () => {
  const { signal } = new AbortController();
  const first = await runSaveBatch(["a", "b"], async () => "failed", signal, () => {});
  const second = await runSaveBatch(
    first.failed,
    async (photo) => photo === "a" ? "saved" : "stopped",
    signal,
    () => {},
    first,
  );
  assert.deepEqual(second, { kind: "cancelled", saved: 1, failed: ["b"], total: 2 });
});

test("retains the partial count if the first attempt stopped with unattempted photos", async () => {
  const { signal } = new AbortController();
  const first = await runSaveBatch(
    ["a", "b"],
    async (photo) => photo === "a" ? "failed" : "stopped",
    signal,
    () => {},
  );
  const second = await runSaveBatch(first.failed, async () => "saved", signal, () => {}, first);
  assert.deepEqual(second, { kind: "cancelled", saved: 1, failed: [], total: 2 });
});
