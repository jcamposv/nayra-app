import assert from "node:assert/strict";
import { test } from "node:test";

import { photoShareOptions } from "./photo-share-options.ts";

test("shares the image with an appropriate type and keeps the button anchor", () => {
  const anchor = { x: 90, y: 170, width: 44, height: 44 };
  assert.deepEqual(photoShareOptions("image.HEIC", anchor), {
    mimeType: "image/heic",
    UTI: "public.heic",
    anchor,
  });
  assert.equal(photoShareOptions("image.jpeg").mimeType, "image/jpeg");
  assert.equal(photoShareOptions("unknown.CR3").mimeType, undefined);
});
