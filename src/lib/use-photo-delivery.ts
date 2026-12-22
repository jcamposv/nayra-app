import { useCallback, useEffect, useRef, useState } from "react";
import type { File } from "expo-file-system";
import { isAvailableAsync, shareAsync } from "expo-sharing";

import type { DownloadItem } from "@/api/client";
import { runSaveBatch, type SaveBatchResult } from "@/lib/gallery-download";
import { reportablePhotoId } from "@/lib/photo-download-report";
import { localFileName } from "@/lib/save-to-phone";
import {
  createPhoneSaver,
  ensureSavePermission,
  withDownloadedPhoto,
} from "@/lib/save-to-phone-native";

export type SaveOutcome = SaveBatchResult<DownloadItem> & { album: string | null };

type Options = {
  galleryId: string | undefined;
  album: string;
  getPhotoLink: (item: DownloadItem) => Promise<DownloadItem | null | undefined>;
  report: (photoId: string | null) => void;
  onStart: () => void;
  onError: (kind: "save" | "share") => void;
  onSaved: () => void;
};

export function usePhotoDelivery({
  galleryId, album, getPhotoLink, report, onStart, onError, onSaved,
}: Options) {
  const [outcome, setOutcome] = useState<SaveOutcome | null>(null);
  const [denied, setDenied] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [sharing, setSharing] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);

  useEffect(() => () => active.current?.abort(), [galleryId]);

  const clearOutcome = useCallback(() => {
    setOutcome(null);
    setDenied(false);
  }, []);

  const deliver = useCallback(
    async (
      item: DownloadItem,
      index: number,
      signal: AbortSignal,
      onFile: (file: File) => Promise<void>,
    ) => {
      const link = await getPhotoLink(item);
      if (link === null || signal.aborted) return "stopped";
      if (!link) return "failed";
      await withDownloadedPhoto(link.url, localFileName(link.name, index), signal, onFile);
      report(reportablePhotoId(link, item));
      return "saved";
    },
    [getPhotoLink, report],
  );

  const saveToPhone = useCallback(
    async (targets: DownloadItem[], retry?: SaveOutcome) => {
      if (targets.length === 0 || active.current) return;
      const controller = new AbortController();
      active.current = controller;
      onStart();
      if (!retry) setOutcome(null);
      setDenied(false);
      const total = targets.length;
      setProgress({ done: 0, total });
      try {
        const permission = await ensureSavePermission();
        if (controller.signal.aborted) return;
        if (permission === "denied") {
          setDenied(true);
          return;
        }
        setOutcome(null);

        const saver = createPhoneSaver(album);
        const result = await runSaveBatch(
          targets,
          async (item, index) => {
            try {
              return await deliver(item, index, controller.signal, saver.save);
            } catch {
              return controller.signal.aborted ? "stopped" : "failed";
            }
          },
          controller.signal,
          (done) => setProgress({ done, total }),
          retry,
        );
        const previousSaved = retry?.saved ?? 0;
        if (
          !retry && !controller.signal.aborted && result.kind === "cancelled" &&
          result.saved === 0 && result.failed.length === 0
        ) return;

        let savedAlbum = saver.album;
        if (retry && previousSaved > 0) {
          if (result.saved === previousSaved) savedAlbum = retry.album;
          else if (retry.album !== savedAlbum) savedAlbum = null;
        }
        setOutcome({ ...result, album: savedAlbum });
        if (result.kind === "done" && result.failed.length === 0) onSaved();
      } catch {
        if (!controller.signal.aborted) onError("save");
      } finally {
        active.current = null;
        setProgress(null);
      }
    },
    [album, deliver, onStart, onError, onSaved],
  );

  const sharePhoto = useCallback(
    async (item: DownloadItem, index: number) => {
      if (active.current) return;
      const controller = new AbortController();
      active.current = controller;
      onStart();
      setSharing(item.name);
      try {
        if (!(await isAvailableAsync())) throw new Error("Share sheet unavailable");
        const result = await deliver(item, index, controller.signal, (file) =>
          shareAsync(file.uri),
        );
        if (result === "failed") onError("share");
      } catch {
        if (!controller.signal.aborted) onError("share");
      } finally {
        active.current = null;
        setSharing(null);
      }
    },
    [deliver, onStart, onError],
  );

  const cancel = useCallback(() => active.current?.abort(), []);

  return { outcome, denied, progress, sharing, clearOutcome, saveToPhone, sharePhoto, cancel };
}
