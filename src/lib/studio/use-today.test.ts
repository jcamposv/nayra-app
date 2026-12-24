import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { device } from "../../../scripts/test/studio-runtime.ts";
import { compileTodayDataForTest } from "../../../scripts/test/compile-today-data.ts";
import { todayApi } from "../../../scripts/test/today-runtime.ts";
import type { TodayState } from "./today.ts";

compileTodayDataForTest();
const { useToday } = await import("./use-today.ts");
const { TodayListHeader } = await import("../../components/studio/today-list-header.tsx");
const yesterday: TodayState = {
  kind: "ready", data: { incomplete: false, actions: [{
    kind: "unopened", id: "old", title: "Yesterday", expiresAt: null, clientName: null, whatsappUrl: null,
  }] },
};

const today: TodayState = {
  kind: "ready", data: { incomplete: false, actions: [{
    kind: "unopened", id: "new", title: "New today", expiresAt: null, clientName: null, whatsappUrl: null,
  }] },
};

for (const transition of ["midnight while open", "foreground after midnight", "manual refresh after midnight", "midnight while scrolled"] as const) {
  test(`filters yesterday before Today replies on ${transition}`, async (context) => {
    context.mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date("2026-12-24T05:59:58Z") });
    const pending: ((state: TodayState) => void)[] = [];
    context.mock.method(todayApi, "load", () => new Promise<TodayState>((resolve) => pending.push(resolve)));
    let result!: ReturnType<typeof useToday>;
    function Probe({ atTop }: { atTop: boolean }) {
      result = useToday();
      return createElement(TodayListHeader, {
        ...result, atTop, timeZone: "America/Costa_Rica", onRetry: result.refresh,
      });
    }
    device.appState("active");
    let root!: ReactTestRenderer;
    await act(async () => { root = create(createElement(Probe, { atTop: true })); });
    try {
      await act(async () => pending[0](yesterday));
      assert.deepEqual(result.state, yesterday);
      const scrolled = transition === "midnight while scrolled";
      if (scrolled) await act(async () => root.update(createElement(Probe, { atTop: false })));
      if (transition === "midnight while open" || scrolled) {
        await act(async () => context.mock.timers.tick(2000));
      } else if (transition === "manual refresh after midnight") {
        context.mock.timers.setTime(Date.parse("2026-12-24T06:00:01Z"));
        await act(async () => { void result.refresh(); });
      } else {
        await act(async () => device.appState("background"));
        context.mock.timers.setTime(Date.parse("2026-12-24T14:00:00Z"));
        await act(async () => device.appState("active"));
      }
      assert.equal(pending.length, 2);
      assert.equal(result.day, "2026-12-24");
      assert.equal(Boolean(result.state), false);
      assert.equal(result.loading, true);
      await act(async () => pending[1](today));
      assert.deepEqual(result.state, today);
      const tree = () => JSON.stringify(root.toJSON());
      if (scrolled) {
        assert.match(tree(), /"opacity":0/);
        assert.doesNotMatch(tree(), /New today/);
        await act(async () => root.update(createElement(Probe, { atTop: true })));
      }
      assert.match(tree(), /New today/);
      assert.doesNotMatch(tree(), /Yesterday/);
    } finally {
      await act(async () => root.unmount());
    }
  });
}

test("settling yesterday's request after midnight advances the day before the foreground event", async (context) => {
  context.mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date("2026-12-24T05:59:50Z") });
  let reply!: (state: TodayState) => void;
  const load = context.mock.method(todayApi, "load", () => new Promise<TodayState>((resolve) => { reply = resolve; }));
  let result!: ReturnType<typeof useToday>;
  function Probe() {
    result = useToday();
    return createElement(TodayListHeader, {
      ...result, atTop: true, timeZone: "America/Costa_Rica", onRetry: result.refresh,
    });
  }

  device.appState("active");
  let root!: ReactTestRenderer;
  await act(async () => { root = create(createElement(Probe)); });
  try {
    assert.equal(result.day, "2026-12-23");
    assert.equal(result.loading, true);
    await act(async () => device.appState("background"));
    context.mock.timers.setTime(Date.parse("2026-12-24T14:00:00Z"));
    // El callback de red pendiente llega antes de AppState("active").
    await act(async () => reply(yesterday));

    assert.equal(load.mock.callCount(), 1);
    assert.equal(result.loading, false);
    assert.equal(result.day, "2026-12-24");
    assert.equal(result.state, undefined);
    assert.doesNotMatch(JSON.stringify(root.toJSON()), /Yesterday/);
  } finally {
    await act(async () => root.unmount());
    device.appState("active");
  }
});
