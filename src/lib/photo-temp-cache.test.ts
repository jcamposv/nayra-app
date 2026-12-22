import assert from "node:assert/strict";
import { test } from "node:test";

import { createPhotoTempCache, SHARE_RETENTION_MS, transferPhotoFile } from "./photo-temp-cache.ts";

function fixture() {
  let now = 100;
  const contents = new Map<string, number | null>();
  const errors: unknown[] = [];

  function directory(name: string, prefix = "file:///var/mobile/Caches/save-to-phone/") {
    return {
      name,
      uri: `${prefix}${name}/`,
      delete: () => { contents.delete(name); },
      handoffAt: () => contents.get(name) ?? null,
      markHandoff: () => { contents.set(name, now); },
    };
  }

  const reopen = (listedPrefix?: string) => createPhotoTempCache(
    () => [...contents.keys()].map((name) => directory(name, listedPrefix)),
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

test("cleans incomplete shares and keeps a handed-off image after chooser completion", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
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

test("sweeps after a restart and before an operation, without deleting active files", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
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

test("keeps an active iOS operation when the directory listing uses /private/var", async () => {
  const disk = fixture();
  const cache = disk.reopen("file:///private/var/mobile/Caches/save-to-phone/");
  const uuid = "84a2b86f-18f5-464a-9449-084d8149a144";

  await cache.withDirectory(disk.directory(uuid), "save", async () => {
    disk.contents.set(uuid, null);
    disk.contents.set("abandoned", null);
    cache.sweep();
    assert.deepEqual([...disk.contents.keys()], [uuid]);
  });
  assert.equal(disk.contents.size, 0);
});

test("removes an unmarked download even before a full retention interval has elapsed", () => {
  const disk = fixture();
  disk.contents.set("interrupted download", null);
  disk.contents.set("handed off at the same time", 0);

  disk.reopen().sweep(100);

  assert.deepEqual([...disk.contents.keys()], ["handed off at the same time"]);
});

test("does not mark a share aborted while the original is still downloading", async () => {
  const disk = fixture();
  const cache = disk.reopen();
  const controller = new AbortController();
  const directory = disk.directory("interrupted share");

  const completion = cache.withDirectory(directory, "share", (mark) => {
    disk.contents.set(directory.name, null);
    return transferPhotoFile(controller.signal, async () => {
      assert.equal(directory.handoffAt(), null);
      controller.abort();
      return "image";
    }, async () => {
      assert.fail("An aborted download must not open the share sheet");
    }, mark);
  });

  await assert.rejects(completion, /Download cancelled/);
  assert.equal(disk.contents.size, 0);
});

test("sweeps completed shares after retention plus the margin without another app event", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 100 });
  const disk = fixture();
  const cache = disk.reopen();

  await cache.withDirectory(disk.directory("first share"), "share", async (mark) => {
    disk.contents.set("first share", null);
    mark();
  });
  t.mock.timers.tick(5_000);
  disk.setNow(Date.now());
  await cache.withDirectory(disk.directory("second share"), "share", async (mark) => {
    disk.contents.set("second share", null);
    mark();
  });

  t.mock.timers.tick(SHARE_RETENTION_MS + 999 - 5_000);
  assert.equal(disk.contents.size, 2);
  t.mock.timers.tick(1);
  assert.deepEqual([...disk.contents.keys()], ["second share"]);
  t.mock.timers.tick(5_000);
  assert.equal(disk.contents.size, 0);
});
