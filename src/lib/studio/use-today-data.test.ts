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
    result = useTodayData(account, active, sessionCurrent, load);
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
    result = useTodayData(account, true, sessionCurrent, load);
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
    result = useTodayData("A", true, current, load);
    return null;
  }
  let root!: ReactTestRenderer;
  await act(async () => { root = create(createElement(Probe)); });
  try {
    await act(async () => replies[0](ready));
    await act(async () => { void result.refresh(); });
    await act(async () => replies[1]({ kind: "failed" }));
    assert.equal(result.state, ready);
    await act(async () => { void result.refresh(); });
    await act(async () => context.mock.timers.tick(30_000));
    assert.equal(result.state, ready);
    assert.equal(result.loading, false);
  } finally {
    await act(async () => root.unmount());
  }
});
