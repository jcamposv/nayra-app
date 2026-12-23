import { useCallback, useEffect, useRef, useState } from "react";
import type { File } from "expo-file-system";
import { isAvailableAsync, shareAsync } from "expo-sharing";

import type { DownloadItem } from "@/api/client";
import {
  downloadPhotoKey,
  resolveSavedAlbum,
  runSaveBatch,
  shouldShowSaveOutcome,
  type PhotoLink,
  type SaveOutcome,
} from "@/lib/gallery-download";
import { warnPhotoDelivery } from "@/lib/photo-delivery-log";
import { reportablePhotoId } from "@/lib/photo-download-report";
import { photoShareOptions, type ShareAnchor } from "@/lib/photo-share-options";
import type { PhotoTempKind } from "@/lib/photo-temp-cache";
import { sweepPhotoCache, withDownloadedPhoto } from "@/lib/photo-temp-native";
import { localFileName } from "@/lib/save-to-phone";
import { createPhoneSaver, ensureSavePermission } from "@/lib/save-to-phone-native";

type Options = {
  galleryId: string | undefined;
  album: string;
  getPhotoLink: (item: DownloadItem) => Promise<PhotoLink>;
  report: (photoId: string | null) => void;
  onStart: () => void;
  onError: (kind: "save" | "share" | "unavailable") => void;
  onSaved: () => void;
};

export function usePhotoDelivery({
  galleryId, album, getPhotoLink, report, onStart, onError, onSaved,
}: Options) {
  const [outcome, setOutcome] = useState<SaveOutcome | null>(null);
  const [denied, setDenied] = useState(false);
  const [preparingSave, setPreparingSave] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [sharing, setSharing] = useState<string | null>(null);
  const [canShare, setCanShare] = useState(false);
  const active = useRef<AbortController | null>(null);

  useEffect(() => () => active.current?.abort(), [galleryId]);
  useEffect(() => {
    sweepPhotoCache();
    let mounted = true;
    void isAvailableAsync()
      .then((available) => {
        if (mounted) setCanShare(available);
      })
      .catch((cause: unknown) => warnPhotoDelivery("No se pudo consultar si se puede compartir", cause));
    return () => { mounted = false; };
  }, []);

  const clearOutcome = useCallback(() => {
    setOutcome(null);
    setDenied(false);
  }, []);

  const deliver = useCallback(
    async (
      kind: PhotoTempKind,
      item: DownloadItem,
      index: number,
      signal: AbortSignal,
      onFile: (file: File) => Promise<void>,
    ) => {
      const photo = await getPhotoLink(item);
      if (signal.aborted) return "stopped";
      if (photo.kind !== "ready") return photo.kind;
      const { link } = photo;
      const name = localFileName(link.name, index, kind === "share" ? "original" : "lowercase");
      await withDownloadedPhoto(kind, link.url, name, signal, onFile);
      // The metric counts the original downloaded to the phone, including a
      // share sheet the client closes, just like opening it in the browser.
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
      setPreparingSave(true);
      const total = targets.length;
      try {
        const permission = await ensureSavePermission();
        if (controller.signal.aborted) return;
        if (permission === "denied") {
          setDenied(true);
          return;
        }

        setPreparingSave(false);
        setOutcome(null);
        setProgress({ done: 0, total });
        const saver = createPhoneSaver(album);
        const result = await runSaveBatch(
          targets,
          async (item, index) => {
            try {
              return await deliver("save", item, index, controller.signal, saver.save);
            } catch (cause) {
              if (controller.signal.aborted) return "stopped";
              warnPhotoDelivery("No se pudo guardar la foto", cause);
              return "failed";
            }
          },
          controller.signal,
          (done) => setProgress({ done, total }),
          retry,
        );
        if (!shouldShowSaveOutcome(result, controller.signal.aborted)) return;
        setOutcome({ ...result, album: resolveSavedAlbum(retry, result.saved, saver.album) });
        if (result.kind === "done" && result.failed.length === 0) onSaved();
      } catch (cause) {
        if (!controller.signal.aborted) {
          warnPhotoDelivery("No se pudo preparar el guardado", cause);
          onError("save");
        }
      } finally {
        active.current = null;
        setPreparingSave(false);
        setProgress(null);
      }
    },
    [album, deliver, onStart, onError, onSaved],
  );

  const sharePhoto = useCallback(
    async (item: DownloadItem, index: number, anchor?: ShareAnchor) => {
      if (active.current || !canShare) return;
      const controller = new AbortController();
      active.current = controller;
      onStart();
      setSharing(downloadPhotoKey(item));
      try {
        const result = await deliver("share", item, index, controller.signal, (file) =>
          shareAsync(file.uri, photoShareOptions(file.name, anchor)),
        );
        if (result === "unavailable") onError("unavailable");
      } catch (cause) {
        if (!controller.signal.aborted) {
          warnPhotoDelivery("No se pudo compartir la foto", cause);
          onError("share");
        }
      } finally {
        active.current = null;
        setSharing(null);
      }
    },
    [canShare, deliver, onStart, onError],
  );

  const cancel = useCallback(() => active.current?.abort(), []);

  return {
    outcome, denied, progress, sharing, preparingSave, canShare,
    clearOutcome, saveToPhone, sharePhoto, cancel,
  };
}
