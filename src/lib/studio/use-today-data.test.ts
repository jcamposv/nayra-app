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
