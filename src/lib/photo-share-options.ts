import type { SharingOptions } from "expo-sharing";

import { extensionOf } from "./save-to-phone.ts";

export type ShareAnchor = NonNullable<SharingOptions["anchor"]>;

const JPEG = { mimeType: "image/jpeg", UTI: "public.jpeg" };
const TIFF = { mimeType: "image/tiff", UTI: "public.tiff" };
const formats: ReadonlyMap<string, SharingOptions> = new Map([
  ["jpg", JPEG],
  ["jpeg", JPEG],
  ["png", { mimeType: "image/png", UTI: "public.png" }],
  ["heic", { mimeType: "image/heic", UTI: "public.heic" }],
  ["heif", { mimeType: "image/heif", UTI: "public.heif" }],
  ["webp", { mimeType: "image/webp", UTI: "org.webmproject.webp" }],
  ["gif", { mimeType: "image/gif", UTI: "com.compuserve.gif" }],
  ["tif", TIFF],
  ["tiff", TIFF],
  // RAW_EXTENSIONS del servidor Nayra (modules/galleries/lib/raw-formats.ts).
  ["cr2", { mimeType: "image/x-canon-cr2", UTI: "com.canon.cr2-raw-image" }],
  ["cr3", { mimeType: "image/x-canon-cr3", UTI: "com.canon.cr3-raw-image" }],
  ["nef", { mimeType: "image/x-nikon-nef", UTI: "com.nikon.raw-image" }],
  ["nrw", { mimeType: "image/x-nikon-nrw", UTI: "com.nikon.nrw-raw-image" }],
  ["arw", { mimeType: "image/x-sony-arw", UTI: "com.sony.arw-raw-image" }],
  ["raf", { mimeType: "image/x-fuji-raf", UTI: "com.fuji.raw-image" }],
  ["dng", { mimeType: "image/x-adobe-dng", UTI: "com.adobe.raw-image" }],
  ["orf", { mimeType: "image/x-olympus-orf", UTI: "com.olympus.raw-image" }],
  ["rw2", { mimeType: "image/x-panasonic-rw2", UTI: "com.panasonic.rw2-raw-image" }],
  ["pef", { mimeType: "image/x-pentax-pef", UTI: "com.pentax.raw-image" }],
]);

export function photoShareOptions(fileName: string, anchor?: ShareAnchor): SharingOptions {
  return { ...formats.get(extensionOf(fileName) ?? ""), anchor };
}
