import assert from "node:assert/strict";
import { test } from "node:test";
import { finishAuthentication, lockStudio, resumeStudio } from "./lock-state.ts";

const unlocked = { locked: false, cycle: 0, lockCycle: 0 };

for (const awayMs of [59_999, 60_000, 60_001]) {
  test(`resume after ${awayMs} ms respects the threshold and preference`, () => {
    assert.equal(resumeStudio(unlocked, true, 1, awayMs).locked, awayMs >= 60_000);
    assert.equal(resumeStudio(unlocked, false, 1, awayMs).locked, false);
    const client = lockStudio(unlocked);
    assert.equal(client.locked, true);
    assert.equal(resumeStudio(client, true, 1, awayMs).locked, true);
  });
}

test("cancel, failure and stale success leave the studio locked", () => {
  const first = lockStudio(unlocked);
  const next = resumeStudio(first, true, 1, 60_000);
  assert.equal(finishAuthentication(next, next.lockCycle, false).locked, true);
  assert.equal(finishAuthentication(next, first.lockCycle, true).locked, true);
  assert.equal(finishAuthentication(next, next.lockCycle, true).locked, false);
});
