import assert from "node:assert/strict";
import { test } from "node:test";

import { createPhotoTempCache, SHARE_RETENTION_MS, transferPhotoFile } from "./photo-temp-cache.ts";

function fixture() {
  let now = 100;
  const contents = new Map<string, number | null>();
  const errors: unknown[] = [];

  function directory(uri: string) {
    return {
      uri,
      delete: () => { contents.delete(uri); },
      handoffAt: () => contents.get(uri) ?? null,
      markHandoff: () => { contents.set(uri, now); },
    };
  }

  const reopen = () => createPhotoTempCache(
    () => [...contents.keys()].map(directory),
    (cause) => errors.push(cause),
  );
  return { contents, directory, reopen, errors, setNow: (value: number) => { now = value; } };
}

for (const failure of ["none", "download", "abort", "onFile"] as const) {
  test(`removes the save directory after ${failure === "none" ? "success" : failure}`, async () => {
    const disk = fixture();
    const cache = disk.reopen();
    const controller = new AbortController();
    let delivered = false;

    const completion = cache.withDirectory(disk.directory("saved"), "save", (mark) =>
      transferPhotoFile(controller.signal, async () => {
        disk.contents.set("saved", null);
        if (failure === "download") throw new Error("download failed");
        if (failure === "abort") controller.abort();
        return "image";
      }, async (file) => {
        delivered = true;
        assert.equal(file, "image");
        if (failure === "onFile") throw new Error("could not use the image");
      }, mark),
    );
    if (failure === "none") await completion;
    else await assert.rejects(completion);
    assert.equal(delivered, failure === "none" || failure === "onFile");
    assert.equal(disk.contents.size, 0);
  });
}

test("cleans incomplete shares and keeps a handed-off image after chooser completion", async () => {
  const disk = fixture();
  const cache = disk.reopen();
  await assert.rejects(cache.withDirectory(disk.directory("failed share"), "share", async (mark) => {
    disk.contents.set("failed share", null);
    mark();
    throw new Error("chooser did not open");
  }));
  assert.equal(disk.contents.has("failed share"), false);

  await cache.withDirectory(disk.directory("handed off"), "share", async (mark) => {
    disk.contents.set("handed off", null);
    mark();
    assert.equal(disk.contents.get("handed off"), 100);
    disk.setNow(200);
  });
  cache.sweep(200 + SHARE_RETENTION_MS - 1);
  assert.equal(disk.contents.get("handed off"), 200);
  cache.sweep(200 + SHARE_RETENTION_MS);
  assert.equal(disk.contents.has("handed off"), false);
});

test("sweeps after a restart and before an operation, without deleting active files", async () => {
  const disk = fixture();
  disk.contents.set("interrupted save", null);
  disk.contents.set("recent handoff", SHARE_RETENTION_MS);
  disk.contents.set("expired handoff", 10);
  const afterRestart = disk.reopen();
  afterRestart.sweep(SHARE_RETENTION_MS + 10);
  assert.deepEqual([...disk.contents.keys()], ["recent handoff"]);

  disk.contents.set("more leftovers", null);
  disk.setNow(Date.now());
  await afterRestart.withDirectory(disk.directory("active"), "share", async (mark) => {
    disk.contents.set("active", null);
    assert.equal(disk.contents.has("more leftovers"), false);
    afterRestart.sweep(Date.now());
    assert.equal(disk.contents.has("active"), true);
    mark();
    afterRestart.sweep(Date.now() + SHARE_RETENTION_MS);
    assert.equal(disk.contents.has("active"), true);
  });
  assert.deepEqual(disk.errors, []);
});
