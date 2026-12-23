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
