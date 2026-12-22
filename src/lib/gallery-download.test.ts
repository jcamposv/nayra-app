import assert from "node:assert/strict";
import { test } from "node:test";

import { indexDownloadPhotos, removeUnavailableRetries, resolveSavedAlbum, runSaveBatch, shouldShowSaveOutcome, signedPhotoLink } from "./gallery-download.ts";

test("uses only the current signed link for the authorized photo", () => {
  const photo = { name: "one.jpg", photoId: "one", url: "https://example.test/old" };
  const fresh = { ...photo, url: "https://example.test/new" };
  assert.equal(signedPhotoLink(indexDownloadPhotos([fresh]), photo), fresh);
  assert.equal(signedPhotoLink(new Map(), photo), undefined);
  assert.equal(signedPhotoLink(indexDownloadPhotos([{ ...fresh, url: "" }]), photo), undefined);
  assert.equal(signedPhotoLink(indexDownloadPhotos([{ ...fresh, photoId: "two" }]), photo), undefined);
  assert.equal(
    signedPhotoLink(indexDownloadPhotos([{ ...fresh, code: "02" }]), { ...photo, code: "01" }),
    undefined,
  );
});

test("resolves older server responses with names and no photo IDs", () => {
  const photo = { name: "one.jpg", url: "https://example.test/signed" };
  assert.equal(signedPhotoLink(indexDownloadPhotos([photo]), photo), photo);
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
  assert.deepEqual(first, { kind: "done", saved: 1, failed: ["b", "c"], unavailable: 0, total: 3 });

  const tried: string[] = [];
  progress.length = 0;
  const second = await runSaveBatch(first.failed, async (photo) => {
    tried.push(photo);
    return photo === "b" ? "saved" : "failed";
  }, signal, (done) => progress.push(done), first);
  assert.deepEqual(tried, ["b", "c"]);
  assert.deepEqual(progress, [1, 2]);
  assert.deepEqual(second, { kind: "done", saved: 2, failed: ["c"], unavailable: 0, total: 3 });

  const third = await runSaveBatch(second.failed, async () => "saved", signal, () => {}, second);
  assert.deepEqual(third, { kind: "done", saved: 3, failed: [], unavailable: 0, total: 3 });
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
  assert.deepEqual(second, { kind: "cancelled", saved: 1, failed: ["b"], unavailable: 0, total: 2 });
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
  assert.deepEqual(second, { kind: "cancelled", saved: 1, failed: [], unavailable: 0, total: 2 });
});

test("a photo remains identifiable when the server renumbers duplicate names", () => {
  const first = { name: "one.jpg", photoId: "one", url: "https://example.test/1" };
  const second = { ...first, name: "one-2.jpg", photoId: "two" };
  const renamed = { ...second, name: "one.jpg", url: "https://example.test/2" };
  const links = indexDownloadPhotos([renamed]);
  assert.equal(signedPhotoLink(links, first), undefined);
  assert.equal(signedPhotoLink(links, second), renamed);
  const duplicates = indexDownloadPhotos([first, renamed]);
  assert.equal(signedPhotoLink(duplicates, first), first);
  assert.equal(signedPhotoLink(duplicates, second), renamed);
});

test("only retryable errors remain in the batch after photos leave the code's scope", async () => {
  const { signal } = new AbortController();
  const photos = ["a", "b", "c", "d"].map((name) => ({ name, url: "https://example.test" }));
  const first = await runSaveBatch(photos, async ({ name }) => {
    if (name === "a") return "saved";
    if (name === "d") return "unavailable";
    return "failed";
  }, signal, () => {});
  assert.deepEqual(first, {
    kind: "done", saved: 1, failed: photos.slice(1, 3), unavailable: 1, total: 3,
  });

  const current = removeUnavailableRetries(
    { ...first, album: "Gallery" },
    indexDownloadPhotos([photos[0], photos[2]]),
  );
  assert.deepEqual(current.failed, [photos[2]]);
  assert.equal(current.unavailable, 2);
  const retry = await runSaveBatch(current.failed, async () => "saved", signal, () => {}, current);
  assert.deepEqual(retry, { kind: "done", saved: 2, failed: [], unavailable: 2, total: 2 });
});

test("only names an album if all prior and current saves went there", () => {
  const previous = { kind: "done", saved: 1, failed: [], unavailable: 0, total: 1, album: "Gallery" } as const;
  const outcome = { ...previous, failed: [] };
  assert.equal(resolveSavedAlbum(undefined, 1, "Gallery"), "Gallery");
  assert.equal(resolveSavedAlbum(outcome, 1, null), "Gallery");
  assert.equal(resolveSavedAlbum(outcome, 2, "Gallery"), "Gallery");
  assert.equal(resolveSavedAlbum(outcome, 2, "Second album"), null);
  assert.equal(resolveSavedAlbum({ ...outcome, album: null }, 2, "Gallery"), null);
});

test("suppresses an empty result after a link refresh error but shows cancellation and scope changes", () => {
  const result = { kind: "cancelled", saved: 0, failed: [], unavailable: 0, total: 2 } as const;
  const outcome = { ...result, failed: [] };
  assert.equal(shouldShowSaveOutcome(outcome, false), false);
  assert.equal(shouldShowSaveOutcome(outcome, true), true);
  assert.equal(shouldShowSaveOutcome({ ...outcome, unavailable: 1 }, false), true);
  assert.equal(shouldShowSaveOutcome({ ...outcome, saved: 1 }, false), true);
});
