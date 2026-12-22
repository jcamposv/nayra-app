import { memo } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { Check, Download, Share2 } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import type { DownloadItem } from "@/api/client";
import { colors, fonts, fontSize, spacing } from "@/lib/theme";

type Props = {
  items: DownloadItem[];
  urls: Readonly<Record<string, { url: string }>>;
  photoIdByCode: ReadonlyMap<string, string>;
  tileWidth: number;
  selecting: boolean;
  savableNames: ReadonlySet<string>;
  picked: ReadonlySet<string>;
  busy: boolean;
  sharing: string | null;
  onPick: (name: string) => void;
  onOpen: (item: DownloadItem) => void;
  onShare: (item: DownloadItem, index: number) => Promise<void>;
};

export const DownloadPhotoGrid = memo(function DownloadPhotoGrid({
  items, urls, photoIdByCode, tileWidth, selecting, savableNames, picked,
  busy, sharing, onPick, onOpen, onShare,
}: Props) {
  const { t } = useTranslation();
  const width = { width: tileWidth };

  return (
    <View style={styles.grid}>
      {items.map((item, index) => {
        const label = t("download.photo", { number: index + 1 });
        const photoId = item.photoId ?? (item.code ? photoIdByCode.get(item.code) : undefined);
        const thumb = photoId ? urls[photoId]?.url : undefined;
        const pickable = selecting && savableNames.has(item.name);
        const checked = pickable && picked.has(item.name);
        const disabled = busy || (selecting && !pickable);
        const preparing = sharing === item.name;
        return (
          <View key={item.name} style={width}>
            <Pressable
              accessibilityRole={selecting ? "checkbox" : "button"}
              accessibilityState={selecting ? { checked, disabled } : { disabled }}
              accessibilityLabel={
                item.code ? `${label}, ${t("gallery.photoCode", { code: item.code })}` : label
              }
              disabled={disabled}
              onPress={() => selecting ? onPick(item.name) : onOpen(item)}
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
                  <Download size={20} color={colors.foreground} strokeWidth={1.25} />
                )}
              </View>
            </Pressable>
            {selecting ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: busy, busy: preparing }}
                accessibilityLabel={t("download.share.photo", { number: index + 1 })}
                disabled={busy}
                onPress={() => void onShare(item, index)}
                style={({ pressed }) => [styles.share, pressed && styles.pressed]}
              >
                <View style={styles.shareIcon}>
                  {preparing ? <ActivityIndicator color={colors.foreground} /> : (
                    <Share2 size={18} color={colors.foreground} strokeWidth={1.5} />
                  )}
                </View>
              </Pressable>
            )}
          </View>
        );
      })}
    </View>
  );
});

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
