import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createStudioTransport, StudioApiError } from "../../api/studio-transport.ts";
import {
  formatTodayBalance,
  loadToday,
  todayDestination,
  todayWhatsAppLink,
  type TodayAction,
} from "./today.ts";

const item = { id: "gallery-id", title: "Gallery", clientName: null, whatsappUrl: null };
const midnight = "2026-01-01T01:00:00.000Z";
const zone = "America/Costa_Rica";
const actions = [
  { ...item, kind: "unopened", expiresAt: null },
  { ...item, kind: "expiring", expiresAt: midnight },
  { ...item, kind: "missingFinals", expiresAt: null },
  { ...item, id: "appointment-id", kind: "balance", startsAt: midnight, dueCents: 1500, currency: "USD" },
  { ...item, id: "conversation-id", kind: "conversation", lastInboundAt: midnight },
] satisfies TodayAction[];

describe("Qué hacer hoy", () => {
  it("keeps the first five known actions in the order the server sends them", async () => {
    const state = await loadToday(async () => ({
      actions: [
        { kind: "futureAction", title: "Unknown" },
        ...actions.map((action) => ({ ...action, futureField: "ignored" })),
        { ...actions[0], id: "sixth-known-action" },
      ],
      unavailable: [],
    }));
    assert.equal(state.kind, "ready");
    assert.deepEqual(state.data.actions.map(({ kind }) => kind), actions.map(({ kind }) => kind));
    assert.equal(state.data.incomplete, false);
  });

  it("opens all three gallery types in the native gallery screen", () => {
    for (const action of actions.slice(0, 3)) {
      assert.deepEqual(todayDestination(action, zone), { web: false, path: "/studio/gallery/gallery-id" });
    }
  });

  it("opens Finance in the studio's appointment month, including a year boundary", () => {
    assert.deepEqual(todayDestination(actions[3], zone), { web: true, path: "/finance?m=2025-12" });
    assert.deepEqual(todayDestination(actions[3], "UTC"), { web: true, path: "/finance?m=2026-01" });
  });

  it("opens the conversation directly in the web inbox", () => {
    assert.deepEqual(todayDestination(actions[4], zone), {
      web: true,
      path: "/assistant?conversation=conversation-id",
    });
  });

  it("shows available tasks and a generic warning for known and unknown sources", async () => {
    for (const source of ["finance", "futureSource"]) {
      assert.deepEqual(await loadToday(async () => ({ actions, unavailable: [source] })), {
        kind: "ready",
        data: { actions, incomplete: true },
      });
    }
  });

  it("shows a retry warning even when a partial response has no available tasks", async () => {
    assert.deepEqual(await loadToday(async () => ({ actions: [], unavailable: ["galleries"] })), {
      kind: "ready",
      data: { actions: [], incomplete: true },
    });
  });

  it("shows a failure state when the entire request fails", async () => {
    assert.deepEqual(await loadToday(async () => { throw new StudioApiError("server_error", 500); }), {
      kind: "failed",
    });
  });

  it("hides the card on a plan-required 403 and on older servers returning 404", async () => {
    for (const error of [new StudioApiError("plan_required", 403), new StudioApiError("server_error", 404)]) {
      assert.deepEqual(await loadToday(async () => { throw error; }), { kind: "hidden" });
    }
  });

  it("keeps Galerías available when only the Today endpoint returns plan_required", async () => {
    const transport = createStudioTransport({
      base: "https://example.test/api/studio/v1",
      token: async () => ({ token: "fixture", user: "fixture-user" }),
      fetch: async (url) => url.endsWith("/today")
        ? Response.json({ error: "plan_required" }, { status: 403 })
        : Response.json(url.endsWith("/me") ? { modules: { app: true } } : { galleries: [] }),
    });
    transport.setHandlers({
      onUnauthorized: () => assert.fail("unexpected logout"),
      onBlocked: () => assert.fail("unexpected account block"),
      onPlanRequired: () => assert.fail("unexpected plan overlay"),
      onMfaRequired: () => assert.fail("unexpected MFA prompt"),
    });

    await transport.request("/me");
    assert.deepEqual(await loadToday(() => transport.request("/today")), { kind: "hidden" });
    assert.deepEqual(await transport.request("/galleries"), { galleries: [] });
  });

  it("hides an empty successful card, including responses with only unknown actions", async () => {
    for (const actions of [[], [{ kind: "futureAction" }]]) {
      assert.deepEqual(await loadToday(async () => ({ actions, unavailable: [] })), { kind: "hidden" });
    }
  });

  it("formats monetary amounts in the received currency's minor units", () => {
    assert.equal(formatTodayBalance(1234, "USD", "en-US"), "$12.34");
    assert.equal(formatTodayBalance(1234, "JPY", "en-US"), "¥1,234");
    assert.match(formatTodayBalance(1234, "KWD", "en-US"), /1\.234/);
  });

  it("only accepts wa.me links and preserves the recipient and draft", () => {
    const valid = "https://wa.me/50612345678?text=Ol%C3%A1%20%26%20hola";
    assert.deepEqual(todayWhatsAppLink(valid), {
      web: valid,
      native: "whatsapp://send?phone=50612345678&text=Ol%C3%A1%20%26%20hola",
    });
    for (const invalid of [
      null, "http://wa.me/123", "whatsapp://send?phone=123", "https://wa.me.evil.test/123",
      "https://wa.me@evil.test/123", "https://user@wa.me/123", "https://wa.me:8080/123",
      "https://wa.me/123/456", "https://wa.me/\\evil.test/123",
    ]) {
      assert.equal(todayWhatsAppLink(invalid), null, String(invalid));
    }
  });
});
