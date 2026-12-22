import { memo, useRef, type RefObject } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { Check, ExternalLink, Share2 } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import type { DownloadItem } from "@/api/client";
import { downloadPhotoKey } from "@/lib/gallery-download";
import type { ShareAnchor } from "@/lib/photo-share-options";
import { colors, fonts, fontSize, spacing } from "@/lib/theme";

type Props = {
  items: DownloadItem[];
  urls: Readonly<Record<string, { url: string }>>;
  photoIdByCode: ReadonlyMap<string, string>;
  tileWidth: number;
  selecting: boolean;
  savableKeys: ReadonlySet<string>;
  picked: ReadonlySet<string>;
  busy: boolean;
  sharing: string | null;
  canShare: boolean;
  container: RefObject<View | null>;
  onPick: (key: string) => void;
  onOpen: (item: DownloadItem) => Promise<void>;
  onShare: (item: DownloadItem, index: number, anchor?: ShareAnchor) => Promise<void>;
};

export const DownloadPhotoGrid = memo(function DownloadPhotoGrid({
  items, urls, photoIdByCode, tileWidth, selecting, savableKeys, picked,
  busy, sharing, canShare, container, onPick, onOpen, onShare,
}: Props) {
  const { t } = useTranslation();
  const width = { width: tileWidth };

  return (
    <View style={styles.grid}>
      {items.map((item, index) => {
        const key = downloadPhotoKey(item);
        const label = t("download.photo", { number: index + 1 });
        const photoId = item.photoId ?? (item.code ? photoIdByCode.get(item.code) : undefined);
        const thumb = photoId ? urls[photoId]?.url : undefined;
        const pickable = selecting && savableKeys.has(key);
        const checked = pickable && picked.has(key);
        const disabled = busy || (selecting && !pickable);
        const preparing = sharing === key;
        return (
          <View key={key} style={width}>
            <Pressable
              accessibilityRole={selecting ? "checkbox" : "button"}
              accessibilityState={selecting ? { checked, disabled } : { disabled }}
              accessibilityLabel={
                item.code ? `${label}, ${t("gallery.photoCode", { code: item.code })}` : label
              }
              disabled={disabled}
              onPress={() => selecting ? onPick(key) : void onOpen(item)}
              style={({ pressed }) => [
                pressed && styles.pressed,
                selecting && !pickable && styles.unpickable,
              ]}
            >
              <View style={styles.thumb}>
                {thumb && photoId ? (
                  <Image
                    source={{ uri: thumb, cacheKey: photoId }}
                    cachePolicy="memory-disk"
                    contentFit="cover"
                    transition={140}
                    style={styles.thumbImage}
                  />
                ) : null}
                {pickable ? (
                  <View style={[styles.check, checked && styles.checkOn]} aria-hidden>
                    {checked ? <Check size={16} color={colors.onPrimary} /> : null}
                  </View>
                ) : null}
              </View>
              <View style={styles.caption}>
                <Text style={styles.label} numberOfLines={1}>{label}</Text>
                {selecting ? null : (
                  <ExternalLink size={20} color={colors.foreground} strokeWidth={1.25} />
                )}
              </View>
            </Pressable>
            {selecting || !canShare ? null : (
              <ShareButton
                label={t("download.share.photo", { number: index + 1 })}
                busy={busy}
                preparing={preparing}
                container={container}
                onShare={(anchor) => void onShare(item, index, anchor)}
              />
            )}
          </View>
        );
      })}
    </View>
  );
});

function ShareButton({
  label, busy, preparing, container, onShare,
}: {
  label: string;
  busy: boolean;
  preparing: boolean;
  container: RefObject<View | null>;
  onShare: (anchor?: ShareAnchor) => void;
}) {
  const button = useRef<View>(null);

  function onPress() {
    const buttonView = button.current;
    const containerView = container.current;
    if (Platform.OS !== "ios" || !Platform.isPad || !buttonView || !containerView) {
      onShare();
      return;
    }
    // Window measurements include the scroll offset. Expo wants the rect in
    // the presenting view, so subtract the position of our screen container.
    containerView.measureInWindow((left, top) => {
      buttonView.measureInWindow((x, y, width, height) => {
        if (button.current !== buttonView || container.current !== containerView) return;
        onShare({ x: x - left, y: y - top, width, height });
      });
    });
  }

  return (
    <Pressable
      ref={button}
      collapsable={false}
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, busy: preparing }}
      accessibilityLabel={label}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [styles.share, pressed && styles.pressed]}
    >
      <View style={styles.shareIcon}>
        {preparing ? <ActivityIndicator color={colors.foreground} /> : (
          <Share2 size={18} color={colors.foreground} strokeWidth={1.5} />
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  thumb: { aspectRatio: 2 / 3, backgroundColor: colors.surface },
  thumbImage: { flex: 1 },
  caption: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    height: 44,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  label: {
    flexShrink: 1,
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  pressed: { opacity: 0.6 },
  unpickable: { opacity: 0.4 },
  check: {
    position: "absolute",
    top: spacing.xs,
    right: spacing.xs,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.onPrimary,
    backgroundColor: "rgba(15, 15, 15, 0.25)",
    alignItems: "center",
    justifyContent: "center",
  },
  checkOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  share: {
    position: "absolute",
    top: 0,
    right: 0,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  shareIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.canvas,
    alignItems: "center",
    justifyContent: "center",
  },
});
