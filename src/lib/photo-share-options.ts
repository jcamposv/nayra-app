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
]);

export function photoShareOptions(fileName: string, anchor?: ShareAnchor): SharingOptions {
  return { ...formats.get(extensionOf(fileName) ?? ""), anchor };
}
