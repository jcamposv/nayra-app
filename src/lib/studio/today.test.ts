import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { formatMoney } from "./money.ts";
import { createStudioTransport, StudioApiError } from "../../api/studio-transport.ts";
import {
  loadToday,
  todayDestination,
  todayWhatsAppLink,
  type TodayAction,
} from "./today.ts";

const item = { id: "00000000-0000-4000-8000-000000000001", title: "Gallery", clientName: null, whatsappUrl: null };
const midnight = "2026-01-01T01:00:00.000Z";
const actions = [
  { ...item, kind: "unopened", expiresAt: null },
  { ...item, kind: "expiring", expiresAt: midnight },
  { ...item, kind: "missingFinals", expiresAt: null },
  { ...item, id: "00000000-0000-4000-8000-000000000002", kind: "balance", startsAt: midnight, dueCents: 1500, currency: "USD" },
  { ...item, id: "00000000-0000-4000-8000-000000000003", kind: "conversation", lastInboundAt: midnight },
] satisfies TodayAction[];

describe("Qué hacer hoy", () => {
  it("keeps the first five known actions in the order the server sends them", async () => {
    const state = await loadToday(async () => ({
      actions: [
        { kind: "futureAction", title: "Unknown" },
        ...actions.map((action) => ({ ...action, futureField: "ignored" })),
        { ...actions[0], id: "00000000-0000-4000-8000-000000000004" },
      ],
      unavailable: [],
    }));
    assert.equal(state.kind, "ready");
    assert.deepEqual(state.data.actions.map(({ kind }) => kind), actions.map(({ kind }) => kind));
    assert.equal(state.data.incomplete, false);
  });

  it("opens gallery and appointment routes natively, with no conversation route", () => {
    for (const action of actions.slice(0, 3)) {
      assert.deepEqual(todayDestination(action), { pathname: "/studio/gallery/[id]", params: { id: action.id } });
    }
    assert.deepEqual(todayDestination(actions[3]), {
      pathname: "/studio/appointment/[id]",
      params: { id: actions[3].id, startsAt: midnight },
    });
    assert.equal(todayDestination(actions[4]), null);
  });

  it("keeps valid rows when action fields or response arrays are malformed", async () => {
    const result = await loadToday(async () => ({
      actions: [
        null, 12, { ...actions[0], id: "bad-id" }, { ...actions[0], title: "" },
        { ...actions[1], expiresAt: null }, { ...actions[1], expiresAt: "garbage" },
        { ...actions[2], whatsappUrl: 123 }, { ...actions[3], startsAt: "garbage" },
        { ...actions[3], dueCents: -1 }, { ...actions[3], dueCents: 10.5 },
        { ...actions[3], currency: "US" }, { ...actions[4], lastInboundAt: null },
        actions[0], actions[3],
      ],
    }));
    assert.deepEqual(result, { kind: "ready", data: { actions: [actions[0], actions[3]], incomplete: false } });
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

  it("uses the shared plan lock when Today returns plan_required", async () => {
    const transport = createStudioTransport({
      base: "https://example.test/api/studio/v1",
      token: async () => ({ token: "fixture", user: "fixture-user" }),
      fetch: async (url) => url.endsWith("/today")
        ? Response.json({ error: "plan_required" }, { status: 403 })
        : Response.json({ modules: { app: true } }),
    });
    let notifications = 0;
    transport.setHandlers({
      onUnauthorized: () => assert.fail("unexpected logout"),
      onBlocked: () => assert.fail("unexpected account block"),
      onPlanRequired: () => { notifications += 1; },
      onMfaRequired: () => assert.fail("unexpected MFA prompt"),
    });

    await transport.request("/me");
    assert.deepEqual(await loadToday(() => transport.request("/today")), { kind: "hidden" });
    assert.equal(notifications, 1);
    await assert.rejects(transport.request("/galleries"), { code: "plan_required" });
  });

  it("hides an empty successful card, including responses with only unknown actions", async () => {
    for (const actions of [[], [{ kind: "futureAction" }]]) {
      assert.deepEqual(await loadToday(async () => ({ actions, unavailable: [] })), { kind: "hidden" });
    }
  });

  it("formats balances using the server's currency units", () => {
    assert.equal(formatMoney(1234, "USD", "en-US"), "$12.34");
    assert.match(formatMoney(3500000, "COP", "en-US"), /35,000\.00/);
    assert.match(formatMoney(15000, "CLP", "en-US"), /15,000$/);
    assert.match(formatMoney(15000, "PYG", "en-US"), /15,000$/);
    assert.match(formatMoney(15000, "CRC", "en-US"), /150\.00/);
    assert.match(formatMoney(1234, "KWD", "en-US"), /12\.34/);
  });

  it("only accepts wa.me links and preserves the recipient and draft", () => {
    const valid = "https://wa.me/50612345678?text=Ol%C3%A1%20%26%20hola";
    assert.equal(todayWhatsAppLink(valid), valid);
    for (const invalid of [
      null, 123, "http://wa.me/123", "whatsapp://send?phone=123", "https://wa.me.evil.test/123",
      "https://wa.me@evil.test/123", "https://user@wa.me/123", "https://wa.me:8080/123",
      "https://wa.me/123/456", "https://wa.me/\\evil.test/123",
    ]) {
      assert.equal(todayWhatsAppLink(invalid), null, String(invalid));
    }
  });
});

it("keeps a slow response alive after the skeleton deadline", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let reply!: (value: unknown) => void;
  const request = new Promise<unknown>((resolve) => { reply = resolve; });
  let response: unknown;
  const reading = loadToday(() => request).then((state) => { response = state; });
  context.mock.timers.tick(4001);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(response, undefined);
  reply({ actions: [{ ...actions[0], clientName: undefined, whatsappUrl: undefined }] });
  await reading;
  assert.deepEqual(response, { kind: "ready", data: { actions: [actions[0]], incomplete: false } });
});
