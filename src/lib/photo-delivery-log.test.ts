import assert from "node:assert/strict";
import { test } from "node:test";

import { warnPhotoDelivery } from "./photo-delivery-log.ts";

test("logs only the error identifier, even if the error contains a URL", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const error = new TypeError("Download failed for https://example.test/signed?token=test");
  warnPhotoDelivery("Download failed", error);
  assert.deepEqual(warn.mock.calls[0].arguments, ["Download failed", "TypeError"]);
  error.name = error.message;
  warnPhotoDelivery("Download failed", error);
  assert.deepEqual(warn.mock.calls[1].arguments, ["Download failed", "Error"]);
});
