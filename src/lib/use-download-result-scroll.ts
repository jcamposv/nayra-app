import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";
import type { FlatList } from "react-native";

import type { DownloadItem } from "@/api/client";
import type { SaveOutcome } from "@/lib/gallery-download";

const NO_RESULT: { batch: SaveOutcome | null; denied: boolean; error: string | null } = {
  batch: null, denied: false, error: null,
};

export function useDownloadResultScroll(
  list: RefObject<FlatList<DownloadItem> | null>,
  batch: SaveOutcome | null,
  denied: boolean,
  error: string | null,
) {
  const frame = useRef<number | null>(null);
  const previous = useRef(NO_RESULT);
  const awaitingLayout = useRef(false);

  const cancelScroll = useCallback(() => {
    if (frame.current === null) return;
    cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);

  const scrollAfterLayout = useCallback(() => {
    cancelScroll();
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      list.current?.scrollToEnd({ animated: true });
    });
  }, [cancelScroll, list]);

  const stopWaiting = useCallback(() => {
    awaitingLayout.current = false;
    cancelScroll();
  }, [cancelScroll]);

  useLayoutEffect(() => () => {
    previous.current = NO_RESULT;
    stopWaiting();
  }, [stopWaiting]);

  useLayoutEffect(() => {
    const last = previous.current;
    previous.current = { batch, denied, error };
    const newResult = (batch && batch !== last.batch) || (denied && !last.denied) ||
      (error && error !== last.error);
    // Un aviso nuevo puede ocupar la misma altura. Quitar un aviso no devuelve al pie.
    if (newResult) {
      awaitingLayout.current = true;
      scrollAfterLayout();
    }
    if (!batch && !denied && !error) stopWaiting();
  }, [batch, denied, error, stopWaiting, scrollAfterLayout]);

  const onContentSizeChange = useCallback(() => {
    if (!awaitingLayout.current) return;
    // El primer frame puede llegar antes de que FlatList mida el pie.
    awaitingLayout.current = false;
    scrollAfterLayout();
  }, [scrollAfterLayout]);

  return { onContentSizeChange, onScrollBeginDrag: stopWaiting };
}
