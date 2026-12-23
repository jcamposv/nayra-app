import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Linking, router } from "../../../scripts/test/today-runtime.ts";
import type { TodayAction } from "./today.ts";

const { TodayCard } = await import("../../components/studio/today-card.tsx");
const expiration = "2026-12-25T06:00:00.000Z";
const item = {
  id: "00000000-0000-4000-8000-000000000001",
  title: "Demo",
  clientName: null,
  whatsappUrl: null,
};

test("shows the exact studio-local cutoff, uses native routes and opens the original draft", async (context) => {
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
      day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Costa_Rica",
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

const { TodayListHeader } = await import("../../components/studio/today-list-header.tsx");

test("expires the initial skeleton at four seconds and waits for the top before inserting a late card", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const props = {
    active: true, atTop: true, state: undefined as import("./today.ts").TodayState | undefined,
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
  const props = { active: true, atTop: true, timeZone: "UTC", loading: false, onRetry: () => {} };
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
  const base = { active: true, atTop: true, timeZone: "UTC", loading: true, onRetry: () => {}, state: undefined };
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
  const props = { active: false, atTop: true, state: undefined, timeZone: "UTC", loading: false, onRetry: () => {} };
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
    state, atTop, active: true, loading: false, timeZone: "UTC", onRetry,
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
