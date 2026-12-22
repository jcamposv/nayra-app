export type PhotoTempKind = "save" | "share";

export type PhotoTempDirectory = {
  uri: string;
  delete: () => void;
  handoffAt: () => number | null;
  markHandoff: () => void;
};

// Android can return from the chooser before the receiving app reads the URI.
export const SHARE_RETENTION_MS = 10 * 60 * 1000;

export function createPhotoTempCache(
  list: () => Iterable<PhotoTempDirectory>,
  onCleanupError: (cause: unknown) => void,
) {
  const active = new Set<string>();

  const remove = (directory: PhotoTempDirectory) => {
    try {
      directory.delete();
    } catch (cause) {
      onCleanupError(cause);
    }
  };

  function sweep(now = Date.now()) {
    try {
      for (const directory of list()) {
        if (active.has(directory.uri)) continue;
        try {
          const handedOff = directory.handoffAt();
          if (handedOff === null || now - handedOff >= SHARE_RETENTION_MS) {
            remove(directory);
          }
        } catch (cause) {
          onCleanupError(cause);
        }
      }
    } catch (cause) {
      onCleanupError(cause);
    }
  }

  async function withDirectory(
    directory: PhotoTempDirectory,
    kind: PhotoTempKind,
    run: (markHandoff: () => void) => Promise<void>,
  ) {
    sweep();
    active.add(directory.uri);
    let keep = false;
    try {
      await run(() => {
        if (kind === "share") directory.markHandoff();
      });
      if (kind === "share") {
        keep = true;
        try {
          // Give the receiver a full window even after a long chooser session.
          directory.markHandoff();
        } catch (cause) {
          onCleanupError(cause);
        }
      }
    } finally {
      active.delete(directory.uri);
      if (!keep) remove(directory);
    }
  }

  return { sweep, withDirectory };
}

export async function transferPhotoFile<T>(
  signal: AbortSignal,
  download: () => Promise<T>,
  onFile: (file: T) => Promise<void>,
  markHandoff: () => void,
): Promise<void> {
  if (signal.aborted) throw new Error("Download cancelled");
  const file = await download();
  if (signal.aborted) throw new Error("Download cancelled");
  markHandoff();
  await onFile(file);
}
