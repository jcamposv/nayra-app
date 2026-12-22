import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { photoShareOptions } from "./photo-share-options.ts";

test("comparte la imagen con su tipo y conserva el ancla del botón", () => {
  const anchor = { x: 90, y: 170, width: 44, height: 44 };
  assert.deepEqual(photoShareOptions("image.HEIC", anchor), {
    mimeType: "image/heic",
    UTI: "public.heic",
    anchor,
  });
  assert.equal(photoShareOptions("image.jpeg").mimeType, "image/jpeg");
  assert.deepEqual(photoShareOptions("archivo.xyz"), { anchor: undefined });
});

test("comparte cada RAW admitido con su MIME y UTI, incluso con la extensión en mayúsculas", () => {
  const anchor = { x: 10, y: 20, width: 44, height: 44 };
  const expected = [
    ["CR2", "image/x-canon-cr2", "com.canon.cr2-raw-image"],
    ["CR3", "image/x-canon-cr3", "com.canon.cr3-raw-image"],
    ["NEF", "image/x-nikon-nef", "com.nikon.raw-image"],
    ["NRW", "image/x-nikon-nrw", "com.nikon.nrw-raw-image"],
    ["ARW", "image/x-sony-arw", "com.sony.arw-raw-image"],
    ["RAF", "image/x-fuji-raf", "com.fuji.raw-image"],
    ["DNG", "image/x-adobe-dng", "com.adobe.raw-image"],
    ["ORF", "image/x-olympus-orf", "com.olympus.raw-image"],
    ["RW2", "image/x-panasonic-rw2", "com.panasonic.rw2-raw-image"],
    ["PEF", "image/x-pentax-pef", "com.pentax.raw-image"],
  ];

  for (const [extension, mimeType, UTI] of expected) {
    assert.deepEqual(photoShareOptions(`foto.${extension}`, anchor), { mimeType, UTI, anchor }, extension);
  }
});

test("la instalación de expo-sharing contiene el parche Swift para RAW", () => {
  const script = fileURLToPath(new URL("../../scripts/check-expo-sharing-patch.mjs", import.meta.url));
  execFileSync(process.execPath, [script], { stdio: ["ignore", "ignore", "inherit"] });
});
