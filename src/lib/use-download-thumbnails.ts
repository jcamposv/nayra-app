import { useCallback, useEffect, useRef } from "react";
import type { FlatListProps } from "react-native";

import type { DownloadItem } from "@/api/client";
import { DOWNLOAD_COLUMNS, visibleThumbIds } from "@/lib/download-photo-layout";

const THUMB_PREFETCH_MARGIN = 2 * DOWNLOAD_COLUMNS;
type OnViewableItemsChanged = NonNullable<FlatListProps<DownloadItem>["onViewableItemsChanged"]>;

export function useDownloadThumbnails(
  items: readonly DownloadItem[],
  getPhotoId: (item: DownloadItem) => string | undefined,
  ensureUrls: (ids: string[]) => void,
): OnViewableItemsChanged {
  const visibleIndexes = useRef<number[]>([]);
  const requestThumbs = useCallback((indexes: number[]) => {
    const ids = visibleThumbIds(items, indexes, getPhotoId, THUMB_PREFETCH_MARGIN);
    if (ids.length) ensureUrls(ids);
  }, [items, getPhotoId, ensureUrls]);

  // El manifiesto puede completar los ids aunque la lista siga en el mismo sitio.
  useEffect(() => {
    requestThumbs(visibleIndexes.current);
  }, [requestThumbs]);

  return useCallback<OnViewableItemsChanged>(({ viewableItems }) => {
    const indexes = viewableItems.flatMap(({ index }) => index === null ? [] : [index]);
    visibleIndexes.current = indexes;
    requestThumbs(indexes);
  }, [requestThumbs]);
}
