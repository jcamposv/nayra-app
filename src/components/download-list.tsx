import { useCallback, useEffect, useState, type ReactElement, type RefObject } from "react";
import {
  AccessibilityInfo, FlatList, StyleSheet, View,
  type FlatListProps, type LayoutChangeEvent, type ListRenderItem, type StyleProp, type ViewStyle,
} from "react-native";

import type { DownloadItem } from "@/api/client";
import { downloadPhotoKey } from "@/lib/gallery-download";
import { DOWNLOAD_COLUMNS, downloadRowLayout } from "@/lib/download-photo-layout";
import { spacing } from "@/lib/theme";

type Props = Required<Pick<FlatListProps<DownloadItem>, "onContentSizeChange" | "onScrollBeginDrag">> & Pick<FlatListProps<DownloadItem>, "automaticallyAdjustKeyboardInsets"> & {
  onViewableItemsChanged: NonNullable<FlatListProps<DownloadItem>["onViewableItemsChanged"]>;
  listRef: RefObject<FlatList<DownloadItem> | null>;
  items: DownloadItem[];
  tileWidth: number;
  contentContainerStyle: StyleProp<ViewStyle>;
  renderItem: ListRenderItem<DownloadItem>;
  header: ReactElement;
  footer: ReactElement | null;
};

const VIEWABILITY = { itemVisiblePercentThreshold: 1 };

const INITIAL_ROWS = 5;
const ACCESSIBLE_INITIAL_ROW_LIMIT = 120;

export function DownloadList({
  listRef, items, tileWidth, contentContainerStyle, header, footer,
  renderItem, onViewableItemsChanged, onContentSizeChange, onScrollBeginDrag, automaticallyAdjustKeyboardInsets,
}: Props) {
  const [headerHeight, setHeaderHeight] = useState(0);
  const [screenReader, setScreenReader] = useState(false);
  useEffect(() => {
    let useInitialValue = true;
    const subscription = AccessibilityInfo.addEventListener("screenReaderChanged", (enabled) => {
      useInitialValue = false;
      setScreenReader(enabled);
    });
    void AccessibilityInfo.isScreenReaderEnabled().then((enabled) => {
      if (useInitialValue) setScreenReader(enabled);
    }, () => {});
    return () => {
      useInitialValue = false;
      subscription.remove();
    };
  }, []);
  const initialRows = screenReader
    ? Math.min(ACCESSIBLE_INITIAL_ROW_LIMIT, Math.max(INITIAL_ROWS, Math.ceil(items.length / DOWNLOAD_COLUMNS)))
    : INITIAL_ROWS;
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
      // La ventana cuenta filas. Con lector, se mantienen más fotos seguidas disponibles para el foco.
      initialNumToRender={initialRows}
      maxToRenderPerBatch={screenReader ? 15 : 5}
      windowSize={screenReader ? 21 : 5}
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
      onScrollBeginDrag={onScrollBeginDrag}
      contentContainerStyle={[styles.content, contentContainerStyle]}
      automaticallyAdjustKeyboardInsets={automaticallyAdjustKeyboardInsets}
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
  header: { paddingBottom: spacing.lg },
  row: { gap: spacing.sm, marginBottom: spacing.sm },
  footer: { flexGrow: 1, paddingTop: spacing.lg },
  footerAfterRows: { paddingTop: spacing.lg - spacing.sm },
});
