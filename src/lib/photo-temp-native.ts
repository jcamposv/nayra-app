import { Platform } from "react-native";
import { randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";

import { warnPhotoDelivery } from "@/lib/photo-delivery-log";
import { createPhotoTempCache, transferPhotoFile, type PhotoTempKind } from "@/lib/photo-temp-cache";

function cacheRoot() {
  return new Directory(Paths.cache, "save-to-phone");
}

function cacheEntry(entry: Directory | File, share = false) {
  const marker = share ? new File(entry.uri, ".handoff") : null;
  return {
    name: entry.name,
    delete: () => {
      if (entry.exists) entry.delete();
    },
    handoffAt: () => marker?.exists ? marker.modificationTime ?? null : null,
    markHandoff: () => marker?.write("shared"),
  };
}

const cache = createPhotoTempCache(function* () {
  const root = cacheRoot();
  if (!root.exists) return;
  for (const entry of root.list()) {
    if (entry instanceof Directory && entry.name === "share") {
      for (const shareEntry of entry.list()) {
        yield cacheEntry(shareEntry, shareEntry instanceof Directory);
      }
    } else {
      // Includes partial files and directories from previous versions.
      yield cacheEntry(entry);
    }
  }
}, (cause) => warnPhotoDelivery("No se pudo limpiar la caché de fotos", cause));

export function sweepPhotoCache(): void {
  if (Platform.OS === "ios" || Platform.OS === "android") cache.sweep();
}

export async function withDownloadedPhoto(
  kind: PhotoTempKind,
  url: string,
  fileName: string,
  signal: AbortSignal,
  onFile: (file: File) => Promise<void>,
): Promise<void> {
  if (signal.aborted) throw new Error("Download cancelled");
  const retain = kind === "share" && Platform.OS === "android";
  const root = cacheRoot();
  const parent = retain ? new Directory(root, "share") : root;
  const directory = new Directory(parent, randomUUID());
  await cache.withDirectory(cacheEntry(directory, retain), retain ? "share" : "save", (markHandoff) => {
    directory.create({ intermediates: true });
    return transferPhotoFile(
      signal,
      () => File.downloadFileAsync(url, new File(directory, fileName), { signal }),
      onFile,
      markHandoff,
    );
  });
}
