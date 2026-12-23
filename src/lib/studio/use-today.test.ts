import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { device } from "../../../scripts/test/studio-runtime.ts";
import { todayApi } from "../../../scripts/test/today-runtime.ts";
import type { TodayState } from "./today.ts";

const { useToday } = await import("./use-today.ts");
const yesterday: TodayState = {
  kind: "ready", data: { incomplete: false, actions: [{
    kind: "unopened", id: "old", title: "Yesterday", expiresAt: null, clientName: null, whatsappUrl: null,
  }] },
};

for (const transition of ["midnight while open", "foreground after midnight"] as const) {
  test(`filters yesterday before Today replies on ${transition}`, async (context) => {
    context.mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date("2026-12-24T05:59:58Z") });
    const pending: ((state: TodayState) => void)[] = [];
    context.mock.method(todayApi, "load", () => new Promise<TodayState>((resolve) => pending.push(resolve)));
    let result!: ReturnType<typeof useToday>;
    function Probe() {
      result = useToday();
      return null;
    }
    device.appState("active");
    let root!: ReactTestRenderer;
    await act(async () => { root = create(createElement(Probe)); });
    try {
      await act(async () => pending[0](yesterday));
      assert.deepEqual(result.state, yesterday);
      if (transition === "midnight while open") {
        await act(async () => context.mock.timers.tick(2000));
      } else {
        await act(async () => device.appState("background"));
        context.mock.timers.setTime(Date.parse("2026-12-24T14:00:00Z"));
        await act(async () => device.appState("active"));
      }
      assert.equal(pending.length, 2);
      assert.equal(result.day, "2026-12-24");
      assert.equal(Boolean(result.state), false);
      assert.equal(result.loading, true);
      await act(async () => pending[1]({ kind: "failed" }));
      assert.deepEqual(result.state, { kind: "failed" });
    } finally {
      await act(async () => root.unmount());
    }
  });
}
