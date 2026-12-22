import type { DownloadItem } from "../api/client";

type DownloadPhoto = Pick<DownloadItem, "name" | "code" | "photoId">;

/** Server names are unique per response, but can change when the scope changes. */
export function downloadPhotoKey(photo: DownloadPhoto): string {
  if (photo.photoId) return `id:${photo.photoId}`;
  if (photo.code) return `code:${photo.code}`;
  return `name:${photo.name}`;
}

export function indexDownloadPhotos(items: readonly DownloadItem[]) {
  return new Map(items.map((item) => [downloadPhotoKey(item), item]));
}

export type PhotoLink =
  | { kind: "stopped" }
  | { kind: "unavailable" }
  | { kind: "ready"; link: DownloadItem };

export function signedPhotoLink(
  items: ReadonlyMap<string, DownloadItem>,
  photo: DownloadPhoto,
): DownloadItem | undefined {
  const link = items.get(downloadPhotoKey(photo));
  if (!link?.url) return;
  if (photo.photoId && link.photoId && photo.photoId !== link.photoId) return;
  if (photo.code && link.code && photo.code !== link.code) return;
  return link;
}

export type SaveBatchResult<T> = {
  kind: "done" | "cancelled";
  saved: number;
  failed: T[];
  unavailable: number;
  total: number;
};

type SaveAttempt = "saved" | "failed" | "unavailable" | "stopped";

export type SaveOutcome = SaveBatchResult<DownloadItem> & { album: string | null };

export function removeUnavailableRetries(
  outcome: SaveOutcome,
  items: ReadonlyMap<string, DownloadItem>,
): SaveOutcome {
  const failed = outcome.failed.filter((item) => signedPhotoLink(items, item));
  const removed = outcome.failed.length - failed.length;
  return removed === 0 ? outcome : {
    ...outcome,
    failed,
    unavailable: outcome.unavailable + removed,
    total: outcome.total - removed,
  };
}

export function resolveSavedAlbum(
  previous: SaveOutcome | undefined,
  saved: number,
  album: string | null,
): string | null {
  if (!previous?.saved) return album;
  if (previous.saved === saved) return previous.album;
  return previous.album === album ? album : null;
}

export function shouldShowSaveOutcome(
  result: SaveBatchResult<DownloadItem>,
  cancelled: boolean,
): boolean {
  return cancelled || result.kind === "done" ||
    result.saved + result.failed.length + result.unavailable > 0;
}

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
  let unavailable = 0;

  for (const [index, target] of targets.entries()) {
    if (signal.aborted) break;
    const attempt = await save(target, index);
    if (attempt === "stopped") break;
    if (attempt === "saved") saved += 1;
    else if (attempt === "unavailable") unavailable += 1;
    else failed.push(target);
    done += 1;
    onProgress(done);
  }

  // If a retry stops early, the remaining targets were already known to fail.
  const retryable = previous ? failed.concat(targets.slice(done)) : failed;

  const total = (previous?.total ?? targets.length) - unavailable;
  return {
    kind: done === targets.length && saved + retryable.length === total ? "done" : "cancelled",
    saved,
    failed: retryable,
    unavailable: (previous?.unavailable ?? 0) + unavailable,
    total,
  };
}
