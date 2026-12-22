import type { DownloadItem } from "../api/client";

type DownloadPhoto = Pick<DownloadItem, "name" | "code" | "photoId">;

export function signedPhotoLink(
  items: ReadonlyMap<string, DownloadItem>,
  photo: DownloadPhoto,
): DownloadItem | undefined {
  const link = items.get(photo.name);
  if (!link?.url) return;
  if (photo.photoId && link.photoId && photo.photoId !== link.photoId) return;
  if (photo.code && link.code && photo.code !== link.code) return;
  return link;
}

export type SaveBatchResult<T> = {
  kind: "done" | "cancelled";
  saved: number;
  failed: T[];
  total: number;
};

type SaveAttempt = "saved" | "failed" | "stopped";

export async function runSaveBatch<T>(
  targets: readonly T[],
  save: (target: T, index: number) => Promise<SaveAttempt>,
  signal: AbortSignal,
  onProgress: (done: number) => void,
  previous?: SaveBatchResult<T>,
): Promise<SaveBatchResult<T>> {
  const failed: T[] = [];
  let saved = previous?.saved ?? 0;
  let done = 0;

  for (const [index, target] of targets.entries()) {
    if (signal.aborted) break;
    const attempt = await save(target, index);
    if (attempt === "stopped") break;
    if (attempt === "saved") saved += 1;
    else failed.push(target);
    done += 1;
    onProgress(done);
  }

  // If a retry stops early, the remaining targets were already known to fail.
  const retryable = previous ? failed.concat(targets.slice(done)) : failed;

  const total = previous?.total ?? targets.length;
  return {
    kind: done === targets.length && saved + retryable.length === total ? "done" : "cancelled",
    saved,
    failed: retryable,
    total,
  };
}
