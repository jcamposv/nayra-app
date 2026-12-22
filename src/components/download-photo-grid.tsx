import { useCallback, useState, type ReactElement, type RefObject } from "react";
import { FlatList, StyleSheet, View, type FlatListProps, type LayoutChangeEvent } from "react-native";

import type { DownloadItem } from "@/api/client";
import { downloadPhotoKey } from "@/lib/gallery-download";
import { DOWNLOAD_COLUMNS, downloadRowLayout, downloadTileWidth } from "@/lib/download-photo-layout";
import { spacing } from "@/lib/theme";

type Props = Pick<FlatListProps<DownloadItem>, "renderItem" | "onViewableItemsChanged" | "onContentSizeChange"> & {
  listRef: RefObject<FlatList<DownloadItem> | null>;
  items: DownloadItem[];
  contentWidth: number;
  centerForm: boolean;
  header: ReactElement;
  footer: ReactElement | null;
};

const VIEWABILITY = { itemVisiblePercentThreshold: 1 };

export function DownloadPhotoGrid({
  listRef, items, contentWidth, centerForm, header, footer,
  renderItem, onViewableItemsChanged, onContentSizeChange,
}: Props) {
  const [headerHeight, setHeaderHeight] = useState(0);
  const tileWidth = downloadTileWidth(contentWidth);
  const measureHeader = useCallback((event: LayoutChangeEvent) => {
    setHeaderHeight(event.nativeEvent.layout.height);
  }, []);
  const getItemLayout = useCallback((_: ArrayLike<DownloadItem> | null | undefined, index: number) =>
    downloadRowLayout(tileWidth, headerHeight, index),
  [tileWidth, headerHeight]);

  return (
    <FlatList
      ref={listRef}
      data={items}
      keyExtractor={downloadPhotoKey}
      renderItem={renderItem}
      numColumns={DOWNLOAD_COLUMNS}
      columnWrapperStyle={styles.row}
      getItemLayout={getItemLayout}
      // Multi-column FlatLists window whole rows.
      initialNumToRender={5}
      maxToRenderPerBatch={5}
      windowSize={5}
      removeClippedSubviews={false}
      ListHeaderComponent={
        <View onLayout={measureHeader} style={items.length ? styles.header : undefined}>
          {header}
        </View>
      }
      ListFooterComponent={footer}
      ListFooterComponentStyle={[styles.footer, items.length > 0 && styles.footerAfterRows]}
      onViewableItemsChanged={onViewableItemsChanged}
      viewabilityConfig={VIEWABILITY}
      onContentSizeChange={onContentSizeChange}
      contentContainerStyle={[styles.content, { maxWidth: contentWidth }, centerForm && styles.centerForm]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    />
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    width: "100%",
    alignSelf: "center",
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  centerForm: { justifyContent: "center" },
  header: { paddingBottom: spacing.lg },
  row: { gap: spacing.sm, marginBottom: spacing.sm },
  footer: { flexGrow: 1, paddingTop: spacing.lg },
  footerAfterRows: { paddingTop: spacing.lg - spacing.sm },
});
