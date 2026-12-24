import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { useTodayData } from "./use-today-data.ts";
import type { TodayState } from "./today.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

test("discards late results after blur or account changes and clears loading", async () => {
  const pending: ((state: TodayState) => void)[] = [];
  const load = () => new Promise<TodayState>((resolve) => pending.push(resolve));
  let current = true;
  const sessionCurrent = () => current;
  let result!: ReturnType<typeof useTodayData>;
  function Probe({ account, active }: { account: string; active: boolean }) {
    result = useTodayData(account, "UTC", active, sessionCurrent, load);
    return null;
  }
  let root!: ReactTestRenderer;
  await act(async () => { root = create(createElement(Probe, { account: "A", active: true })); });
  try {
    assert.equal(result.loading, true);
    result.refresh();
    assert.equal(pending.length, 1);
    await act(async () => root.update(createElement(Probe, { account: "A", active: false })));
    await act(async () => pending[0]({ kind: "failed" }));
    assert.equal(result.loading, false);
    assert.equal(result.state, undefined);

    await act(async () => root.update(createElement(Probe, { account: "A", active: true })));
    await act(async () => root.update(createElement(Probe, { account: "B", active: true })));
    await act(async () => pending[1]({ kind: "failed" }));
    assert.equal(result.state, undefined);
    assert.equal(result.loading, true);
    current = false;
    await act(async () => pending[2]({ kind: "hidden" }));
    assert.equal(result.loading, false);
    assert.equal(result.state, undefined);
  } finally {
    await act(async () => root.unmount());
  }
});

test("a stalled Today request unlocks at 30 seconds and cannot overwrite retries or another account", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const pending: ((state: TodayState) => void)[] = [];
  const load = () => new Promise<TodayState>((resolve) => pending.push(resolve));
  const sessionCurrent = () => true;
  let result!: ReturnType<typeof useTodayData>;
  const currentState = (): TodayState | undefined => result.state;
  function Probe({ account }: { account: string }) {
    result = useTodayData(account, "UTC", true, sessionCurrent, load);
    return null;
  }
  let root!: ReactTestRenderer;
  await act(async () => { root = create(createElement(Probe, { account: "A" })); });
  try {
    await act(async () => context.mock.timers.tick(29_999));
    assert.equal(result.loading, true);
    await act(async () => { void result.refresh(); });
    assert.equal(pending.length, 1);
    await act(async () => context.mock.timers.tick(1));
    assert.equal(result.loading, false);
    assert.equal(currentState()?.kind, "failed");
    await act(async () => { void result.refresh(); });
    assert.equal(pending.length, 2);
    await act(async () => pending[1]({ kind: "hidden" }));
    await act(async () => pending[0]({ kind: "ready", data: { actions: [], incomplete: true } }));
    assert.equal(currentState()?.kind, "hidden");

    await act(async () => { void result.refresh(); });
    await act(async () => context.mock.timers.tick(30_000));
    assert.equal(currentState()?.kind, "hidden");
    await act(async () => root.update(createElement(Probe, { account: "B" })));
    assert.equal(Boolean(currentState()), false);
    await act(async () => pending[3]({ kind: "hidden" }));
    await act(async () => pending[2]({ kind: "failed" }));
    assert.equal(currentState()?.kind, "hidden");
    assert.equal(result.loading, false);
  } finally {
    await act(async () => root.unmount());
  }
});

test("a failed or timed-out refresh preserves the last successful Today card", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const replies: ((state: TodayState) => void)[] = [];
  const load = () => new Promise<TodayState>((resolve) => replies.push(resolve));
  const current = () => true;
  const ready: TodayState = { kind: "ready", data: { actions: [], incomplete: true } };
  let result!: ReturnType<typeof useTodayData>;
  function Probe() {
    result = useTodayData("A", "UTC", true, current, load);
    return null;
  }
  let root!: ReactTestRenderer;
  await act(async () => { root = create(createElement(Probe)); });
  try {
    await act(async () => replies[0](ready));
    await act(async () => { void result.refresh(); });
    await act(async () => replies[1]({ kind: "failed" }));
    assert.deepEqual(result.state, { ...ready, outdated: true });
    await act(async () => { void result.refresh(); });
    await act(async () => context.mock.timers.tick(30_000));
    assert.deepEqual(result.state, { ...ready, outdated: true });
    assert.equal(result.loading, false);
  } finally {
    await act(async () => root.unmount());
  }
});

test("uses the studio day for refresh failures and stores the next account's own result", async (context) => {
  context.mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date("2026-12-24T00:00:00Z") });
  const replies: ((state: TodayState) => void)[] = [];
  const load = () => new Promise<TodayState>((resolve) => replies.push(resolve));
  const current = () => true;
  const cardFor = (id: string): TodayState => ({
    kind: "ready", data: { incomplete: false, actions: [{
      id, title: id, kind: "unopened", expiresAt: null, clientName: null, whatsappUrl: null,
    }] },
  });
  const a = cardFor("gallery-A");
  const b = cardFor("gallery-B");
  let result!: ReturnType<typeof useTodayData>;
  function Probe({ account }: { account: string }) {
    result = useTodayData(account, "America/Costa_Rica", true, current, load);
    return null;
  }
  let root!: ReactTestRenderer;
  await act(async () => { root = create(createElement(Probe, { account: "A" })); });
  try {
    await act(async () => replies[0](a));
    context.mock.timers.setTime(Date.parse("2026-12-24T05:59:59Z"));
    await act(async () => { void result.refresh(); });
    await act(async () => replies[1]({ kind: "failed" }));
    assert.deepEqual(result.state, { ...a, outdated: true });

    // Sigue colgada una lectura de ayer cuando se vuelve a primer plano.
    await act(async () => { void result.refresh(); });
    context.mock.timers.setTime(Date.parse("2026-12-24T06:00:00Z"));
    await act(async () => { void result.refresh(); });
    assert.equal(replies.length, 4);
    assert.equal(result.day, "2026-12-24");
    assert.equal(result.loading, true);
    assert.equal(Boolean(result.state), false);
    await act(async () => replies[3]({ kind: "failed" }));
    await act(async () => replies[2](a));
    assert.deepEqual(result.state, { kind: "failed" });
    await act(async () => { void result.refresh(); });
    await act(async () => replies[4](a));

    await act(async () => root.update(createElement(Probe, { account: "B" })));
    await act(async () => replies[5]({ kind: "failed" }));
    assert.deepEqual(result.state, { kind: "failed" });
    await act(async () => { void result.refresh(); });
    await act(async () => replies[6](b));
    assert.deepEqual(result.state, b);
    await act(async () => { void result.refresh(); });
    await act(async () => replies[7]({ kind: "failed" }));
    assert.deepEqual(result.state, { ...b, outdated: true });
    await act(async () => { void result.refresh(); });
    await act(async () => replies[8](b));
    assert.deepEqual(result.state, b);
  } finally {
    await act(async () => root.unmount());
  }
});

test("a same-day error keeps an empty card hidden, but a next-day first failure is visible", async (context) => {
  context.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.parse("2026-12-24T05:59:58Z") });
  const replies: ((state: TodayState) => void)[] = [];
  const load = () => new Promise<TodayState>((resolve) => replies.push(resolve));
  const current = () => true;
  let result!: ReturnType<typeof useTodayData>;
  function Probe() {
    result = useTodayData("A", "America/Costa_Rica", true, current, load);
    return null;
  }
  let root!: ReactTestRenderer;
  await act(async () => { root = create(createElement(Probe)); });
  try {
    const hidden = { kind: "hidden" } as const;
    await act(async () => replies[0](hidden));
    await act(async () => { void result.refresh(); });
    await act(async () => replies[1]({ kind: "failed" }));
    assert.equal(result.state, hidden);

    context.mock.timers.setTime(Date.parse("2026-12-24T06:00:00Z"));
    await act(async () => { void result.refresh(); });
    assert.equal(Boolean(result.state), false);
    await act(async () => replies[2]({ kind: "failed" }));
    assert.deepEqual(result.state, { kind: "failed" });
  } finally {
    await act(async () => root.unmount());
  }
});
