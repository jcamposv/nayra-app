import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";
import type { FlatList } from "react-native";

import type { DownloadItem } from "@/api/client";
import type { SaveOutcome } from "@/lib/gallery-download";

const LAYOUT_WAIT_MS = 500;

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
  const layoutWait = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const clearLayoutWait = useCallback(() => {
    if (layoutWait.current === null) return;
    clearTimeout(layoutWait.current);
    layoutWait.current = null;
  }, []);

  const stopWaiting = useCallback(() => {
    clearLayoutWait();
    cancelScroll();
  }, [clearLayoutWait, cancelScroll]);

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
      clearLayoutWait();
      // Si el alto no cambia, la espera caduca sin afectar al siguiente cambio de tamaño.
      layoutWait.current = setTimeout(() => {
        layoutWait.current = null;
      }, LAYOUT_WAIT_MS);
      scrollAfterLayout();
    }
    if (!batch && !denied && !error) stopWaiting();
  }, [batch, denied, error, clearLayoutWait, stopWaiting, scrollAfterLayout]);

  const onContentSizeChange = useCallback(() => {
    if (layoutWait.current === null) return;
    // El primer frame puede llegar antes de que FlatList mida el pie.
    clearLayoutWait();
    scrollAfterLayout();
  }, [clearLayoutWait, scrollAfterLayout]);

  return { onContentSizeChange, onScrollBeginDrag: stopWaiting };
}
