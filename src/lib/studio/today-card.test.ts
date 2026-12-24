import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import deviceI18n, { Linking, router } from "../../../scripts/test/today-runtime.ts";
import type { TodayAction } from "./today.ts";

const { TodayCard } = await import("../../components/studio/today-card.tsx");
const expiration = "2026-12-25T06:00:00.000Z";
const item = {
  id: "00000000-0000-4000-8000-000000000001",
  title: "Demo",
  clientName: null,
  whatsappUrl: null,
};

test("shows the studio-local expiry date, uses native routes and opens the original draft", async (context) => {
  const actions: TodayAction[] = [
    { ...item, kind: "expiring", expiresAt: expiration },
    { ...item, kind: "balance", startsAt: expiration, dueCents: 15000, currency: "COP" },
    { ...item, kind: "conversation", lastInboundAt: expiration },
    { ...item, kind: "conversation", id: "00000000-0000-4000-8000-000000000002",
      lastInboundAt: expiration, whatsappUrl: "https://wa.me/123?text=Hello%26Hi" },
  ];
  const opened = context.mock.method(router, "push");
  const linked = context.mock.method(Linking, "openURL");
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(TodayCard, {
      state: { kind: "ready", data: { actions, incomplete: true } },
      loading: false,
      timeZone: "America/Costa_Rica",
      onRetry: () => {},
    }));
  });
  try {
    const date = new Intl.DateTimeFormat("en-US", {
      day: "numeric", month: "short", year: "numeric", timeZone: "America/Costa_Rica",
    }).format(new Date(expiration));
    const output = JSON.stringify(root.toJSON());
    assert.ok(output.includes(`studio.today.expiring ${date}`));
    assert.ok(output.includes("studio.today.conversationUnavailable"));
    const buttons = root.root.findAll((node) => String(node.type) === "Pressable");
    assert.equal(buttons.length, 4); // galería, cita, WhatsApp y reintentar
    assert.equal(buttons[2].props.accessibilityHint, "studio.today.whatsappHint");
    assert.equal(root.root.findAll((node) => String(node.type) === "Notice")[0].props.announce, true);

    await act(async () => {
      buttons[1].props.onPress();
      buttons[2].props.onPress();
    });
    assert.deepEqual(opened.mock.calls[0].arguments[0], {
      pathname: "/studio/appointment/[id]", params: { id: item.id, startsAt: expiration },
    });
    assert.equal(linked.mock.calls[0].arguments[0], actions[3].whatsappUrl);
  } finally {
    await act(async () => root.unmount());
  }
});

test("shows only the studio-local expiry day in every app language", async () => {
  const original = deviceI18n.language;
  try {
    for (const [language, timeZone, expiresAt, date] of [
      // 01:31 UTC del 28 todavía es el 27 en Costa Rica.
      ["es", "America/Costa_Rica", "2026-12-28T01:31:00.000Z", "27 dic 2026"],
      ["es-ES", "America/Costa_Rica", "2026-12-28T01:31:00.000Z", "27 dic 2026"],
      ["en", "America/Costa_Rica", "2026-12-28T01:31:00.000Z", "Dec 27, 2026"],
      ["pt-BR", "America/Costa_Rica", "2026-12-28T01:31:00.000Z", "27 de dez. de 2026"],
      // 18:45 UTC del 27 ya es el 28 en Katmandú (+5:45).
      ["es", "Asia/Kathmandu", "2026-12-27T18:45:00.000Z", "28 dic 2026"],
    ]) {
      deviceI18n.language = language;
      const state: import("./today.ts").TodayState = {
        kind: "ready", data: { actions: [{ ...item, kind: "expiring", expiresAt }], incomplete: false },
      };
      let root!: ReactTestRenderer;
      await act(async () => {
        root = create(createElement(TodayCard, {
          state, loading: false, timeZone, onRetry: () => {},
        }));
      });
      const output = JSON.stringify(root.toJSON());
      await act(async () => root.unmount());
      assert.ok(output.includes(`studio.today.expiring ${date}"`), `${language} ${timeZone}: ${output}`);
    }
  } finally {
    deviceI18n.language = original;
  }
});

const { TodayListHeader } = await import("../../components/studio/today-list-header.tsx");

test("expires the initial skeleton at four seconds and waits for the top before inserting a late card", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const props = {
    active: true, day: "2026-12-23", atTop: true, state: undefined as import("./today.ts").TodayState | undefined,
    timeZone: "UTC", loading: true, onRetry: () => {},
  };
  let root!: ReactTestRenderer;
  const paint = (changes = {}) => createElement(TodayListHeader, { ...props, ...changes });
  await act(async () => { root = create(paint()); });
  try {
    assert.match(JSON.stringify(root.toJSON()), /progressbar/);
    await act(async () => context.mock.timers.tick(3999));
    assert.match(JSON.stringify(root.toJSON()), /progressbar/);
    await act(async () => context.mock.timers.tick(1));
    assert.equal(root.toJSON(), null);
    const state = {
      kind: "ready", data: { actions: [{ ...item, kind: "unopened", expiresAt: null }], incomplete: false },
    };
    await act(async () => root.update(paint({ state, loading: false, atTop: false })));
    assert.equal(root.toJSON(), null);
    await act(async () => root.update(paint({ state, loading: false, atTop: true })));
    assert.match(JSON.stringify(root.toJSON()), /studio.today.unopened/);
    await act(async () => root.update(paint({ state, active: false })));
    assert.match(JSON.stringify(root.toJSON()), /studio.today.unopened/);
  } finally {
    await act(async () => root.unmount());
  }
});

test("isolates a broken Today render and recovers on the next result", async (context) => {
  context.mock.method(console, "error", () => {});
  const warning = context.mock.method(console, "warn", () => {});
  const props = { active: true, day: "2026-12-23", atTop: true, timeZone: "UTC", loading: false, onRetry: () => {} };
  const render = (expiresAt: string) => createElement("div", null, "Gallery list", createElement(TodayListHeader, {
    ...props,
    state: { kind: "ready", data: { actions: [{ ...item, kind: "expiring", expiresAt }], incomplete: false } },
  }));
  let root!: ReactTestRenderer;
  await act(async () => { root = create(render("bad date")); });
  try {
    assert.match(JSON.stringify(root.toJSON()), /Gallery list/);
    assert.doesNotMatch(JSON.stringify(root.toJSON()), /studio.today.expiring/);
    assert.deepEqual(warning.mock.calls[0].arguments, ["No se pudo mostrar Qué hacer hoy", "RangeError"]);
    await act(async () => root.update(render(expiration)));
    assert.match(JSON.stringify(root.toJSON()), /studio.today.expiring/);
  } finally {
    await act(async () => root.unmount());
  }
});

test("holds the skeleton off the top before and after the deadline, even with a hidden response", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const base = { active: true, day: "2026-12-23", atTop: true, timeZone: "UTC", loading: true, onRetry: () => {}, state: undefined };
  const paint = (changes = {}) => createElement(TodayListHeader, { ...base, ...changes });
  let root!: ReactTestRenderer;
  await act(async () => { root = create(paint()); });
  try {
    await act(async () => root.update(paint({ atTop: false })));
    await act(async () => context.mock.timers.tick(1500));
    const hidden = { kind: "hidden" };
    await act(async () => root.update(paint({ atTop: false, state: hidden })));
    assert.equal(root.toJSON() === null, false);
    await act(async () => context.mock.timers.tick(2500));
    assert.equal(root.toJSON() === null, false);
    await act(async () => root.update(paint({ state: hidden })));
    assert.equal(root.toJSON(), null);
  } finally {
    await act(async () => root.unmount());
  }
});

test("the inactive Today header does not start or announce a skeleton at the top", async () => {
  const props = { active: false, day: "2026-12-23", atTop: true, state: undefined, timeZone: "UTC", loading: false, onRetry: () => {} };
  let root!: ReactTestRenderer;
  await act(async () => { root = create(createElement(TodayListHeader, props)); });
  try {
    assert.equal(root.toJSON(), null);
    await act(async () => root.update(createElement(TodayListHeader, { ...props, active: true })));
    assert.match(JSON.stringify(root.toJSON()), /progressbar/);
    await act(async () => root.update(createElement(TodayListHeader, props)));
    assert.doesNotMatch(JSON.stringify(root.toJSON()), /progressbar/);
  } finally {
    await act(async () => root.unmount());
  }
});

test("a failed refresh adds a retry notice only once the gallery list is back at the top", async () => {
  const current: import("./today.ts").TodayState = {
    kind: "ready", data: { actions: [{ ...item, kind: "unopened", expiresAt: null }], incomplete: false },
  };
  let retried = 0;
  const onRetry = () => { retried += 1; };
  const paint = (state: import("./today.ts").TodayState, atTop: boolean) => createElement(TodayListHeader, {
    state, atTop, active: true, day: "2026-12-23", loading: false, timeZone: "UTC", onRetry,
  });
  let root!: ReactTestRenderer;
  await act(async () => { root = create(paint(current, true)); });
  try {
    const outdated = { ...current, outdated: true } as const;
    await act(async () => root.update(paint(outdated, false)));
    const output = () => JSON.stringify(root.toJSON());
    assert.match(output(), /studio.today.unopened/);
    assert.doesNotMatch(output(), /studio.today.outdated/);
    await act(async () => root.update(paint(outdated, true)));
    assert.match(output(), /studio.today.unopened/);
    const [notice] = root.root.findAll((node) => String(node.type) === "Notice");
    assert.equal(notice.props.text, "studio.today.outdated");
    assert.equal(notice.props.announce, true);
    const [retry] = root.root.findAll((node) => String(node.type) === "Pressable" &&
      node.props.accessibilityLabel === "studio.common.retry");
    await act(async () => retry.props.onPress());
    assert.equal(retried, 1);
    await act(async () => root.update(paint(current, true)));
    assert.doesNotMatch(output(), /studio.today.outdated|studio.common.retry/);
  } finally {
    await act(async () => root.unmount());
  }
});

test("rollover hides yesterday without collapsing the header, and a new skeleton can expire again", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const day = "2026-12-23";
  const yesterday: import("./today.ts").TodayState = {
    kind: "ready", data: { actions: [{ ...item, title: "Yesterday", kind: "unopened", expiresAt: null }], incomplete: false },
  };
  const paint = (changes = {}) => createElement(TodayListHeader, {
    active: true, day, atTop: true, state: undefined, timeZone: "UTC", loading: true, onRetry: () => {}, ...changes,
  });
  let root!: ReactTestRenderer;
  await act(async () => { root = create(paint()); });
  try {
    const output = () => JSON.stringify(root.toJSON());
    await act(async () => context.mock.timers.tick(4000));
    assert.equal(root.toJSON(), null);
    await act(async () => root.update(paint({ state: yesterday })));
    assert.match(output(), /Yesterday/);
    const today = { day: "2026-12-24" };
    await act(async () => root.update(paint({ ...today, atTop: false })));
    const preserved = root.root.findAll((node) => node.props.accessibilityElementsHidden === true);
    assert.equal(preserved.length, 1);
    assert.equal(preserved[0].props.pointerEvents, "none");
    assert.equal(preserved[0].props.style.opacity, 0);
    assert.match(output(), /Yesterday/); // Ocupa el mismo espacio, sin dibujarse ni poder tocarse.
    await act(async () => root.update(paint(today)));
    assert.doesNotMatch(output(), /Yesterday/);
    assert.match(output(), /progressbar/);
    await act(async () => context.mock.timers.tick(3999));
    assert.match(output(), /progressbar/);
    await act(async () => context.mock.timers.tick(1));
    assert.equal(root.toJSON(), null);
    await act(async () => root.update(paint({ ...today, state: { kind: "failed" } })));
    assert.match(output(), /studio.today.failed/);
    assert.doesNotMatch(output(), /Yesterday/);
  } finally {
    await act(async () => root.unmount());
  }
});

test("applies only the new day's outcome when returning to the top after a rollover", async () => {
  const old: import("./today.ts").TodayState = {
    kind: "ready", data: { actions: [{ ...item, title: "Yesterday", kind: "unopened", expiresAt: null }], incomplete: false },
  };
  const options = { active: true, timeZone: "UTC", loading: false, onRetry: () => {} };
  const outcomes: import("./today.ts").TodayState[] = [
    { kind: "ready", data: { actions: [{ ...item, title: "New today", kind: "unopened", expiresAt: null }], incomplete: false } },
    { kind: "failed" },
    { kind: "hidden" },
  ];
  for (const state of outcomes) {
    let root!: ReactTestRenderer;
    await act(async () => { root = create(createElement(TodayListHeader, {
      ...options, day: "2026-12-23", atTop: true, state: old,
    })); });
    try {
      await act(async () => root.update(createElement(TodayListHeader, {
        ...options, day: "2026-12-24", atTop: false, state,
      })));
      const held = JSON.stringify(root.toJSON());
      assert.match(held, /Yesterday/);
      assert.match(held, /"opacity":0/);
      await act(async () => root.update(createElement(TodayListHeader, {
        ...options, day: "2026-12-24", atTop: true, state,
      })));
      const output = JSON.stringify(root.toJSON());
      assert.doesNotMatch(output, /Yesterday/);
      if (state.kind === "ready") assert.match(output, /New today/);
      if (state.kind === "failed") assert.match(output, /studio.today.failed/);
      if (state.kind === "hidden") assert.equal(root.toJSON(), null);
    } finally {
      await act(async () => root.unmount());
    }
  }
});
