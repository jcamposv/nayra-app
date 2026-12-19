import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { StudioResumeEvent } from "./privacy-view.tsx";
import { device, Linking, Platform } from "../../../scripts/test/studio-runtime.ts";

const { StudioRouteProvider } = await import("./studio-route.tsx");
const { useBiometricLock } = await import("./use-biometric-lock.ts");
const { confirmAction } = await import("./confirm.ts");

async function openStudio(enabled = true) {
  device.enabled = enabled;
  device.path = "/studio/settings";
  let current = true;
  const sessionCurrent = () => current;
  let lock!: ReturnType<typeof useBiometricLock>;
  const commits: (boolean | null)[] = [];
  function Screen() {
    const state = useBiometricLock(true, sessionCurrent);
    useLayoutEffect(() => {
      lock = state;
      if (state.ready) commits.push(state.locked);
    });
    return null;
  }
  const tree = () => createElement(StudioRouteProvider, null, createElement(Screen));
  let root!: ReactTestRenderer;
  await act(async () => { root = create(tree()); });
  if (enabled) await act(async () => lock.unlock());
  assert.equal(lock.locked, false);
  commits.length = 0;
  return {
    commits,
    lock: () => lock,
    expire() { current = false; },
    async go(path: string) {
      device.path = path;
      await act(async () => root.update(tree()));
    },
    close: async () => { await act(async () => root.unmount()); },
  };
}

for (const destination of ["/gallery", "/access"]) {
  test(`warm link → ${destination} → back commits only locked studio content`, async (t) => {
    const studio = await openStudio();
    t.after(studio.close);
    await studio.go("/a/ABC1234567");
    await studio.go(destination);
    assert.equal(studio.lock().ready, false);
    await studio.go("/studio/settings");
    assert.deepEqual(studio.commits, [true]);
  });
}

test("settings → client → cancelled return → back keeps the lock", async (t) => {
  const studio = await openStudio();
  t.after(studio.close);
  await studio.go("/access");
  await studio.go("/studio/settings");
  await studio.go("/access");
  await studio.go("/studio/settings");
  assert.deepEqual(studio.commits, [true, true]);
});

test("client mode without biometrics returns unlocked", async (t) => {
  const studio = await openStudio(false);
  t.after(studio.close);
  await studio.go("/access");
  await studio.go("/studio/settings");
  assert.deepEqual(studio.commits, [false]);
});

test("iOS discards pending confirmations on studio navigation and warm links", async (t) => {
  Platform.OS = "ios";
  t.after(() => { Platform.OS = "android"; });
  const studio = await openStudio(false);
  t.after(studio.close);
  let requests = 0;
  function ask() {
    confirmAction({
      title: "Delete", message: "", confirm: "OK", cancel: "Cancel",
      onConfirm: () => { requests++; },
    });
    return device.accept;
  }
  const previous = ask();
  await studio.go("/studio");
  previous();
  const sameRoute = ask();
  Linking.open();
  sameRoute();
  assert.equal(requests, 0);
  ask()();
  assert.equal(requests, 1);
});

test("native confirmation cannot run after lock, unlock or session expiry", async (t) => {
  const studio = await openStudio();
  t.after(studio.close);
  let requests = 0;
  const ask = () => {
    confirmAction({
      title: "Delete", message: "", confirm: "OK", cancel: "Cancel",
      destructive: true, onConfirm: () => { requests++; },
    });
    return device.accept;
  };
  const beforeCommit = ask();
  const afterLock = ask();
  const afterUnlock = ask();
  await act(async () => {
    studio.lock().onResume({ nativeEvent: { cycle: 1, awayMs: 65_000 } } as StudioResumeEvent);
    beforeCommit();
  });
  assert.equal(studio.lock().locked, true);
  afterLock();
  await act(async () => studio.lock().unlock());
  afterUnlock();
  assert.equal(requests, 0);
  const valid = ask();
  valid();
  valid();
  assert.equal(requests, 1);
  const stale = ask();
  studio.expire();
  stale();
  assert.equal(requests, 1);
});
