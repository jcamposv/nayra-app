import { memo, useCallback, useRef, type ReactNode, type RefObject } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Image } from "expo-image";
import { Check, ExternalLink, Share2 } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import type { DownloadItem } from "@/api/client";
import { downloadPhotoKey } from "@/lib/gallery-download";
import { DOWNLOAD_PHOTO_ASPECT_RATIO, DOWNLOAD_PHOTO_CAPTION_HEIGHT } from "@/lib/download-photo-layout";
import type { ShareAnchor } from "@/lib/photo-share-options";
import { colors, fonts, fontSize, spacing } from "@/lib/theme";

type TileProps = {
  item: DownloadItem;
  index: number;
  tileStyle: StyleProp<ViewStyle>;
  photoId?: string;
  thumb?: string;
  disabled: boolean;
};

function useTileLabels(item: DownloadItem, index: number) {
  const { t } = useTranslation();
  const label = t("download.photo", { number: index + 1 });
  const accessibilityLabel = item.code
    ? `${label}, ${t("gallery.photoCode", { code: item.code })}`
    : label;
  return { label, accessibilityLabel, t };
}

function Thumbnail({ photoId, thumb, children }: {
  photoId?: string;
  thumb?: string;
  children?: ReactNode;
}) {
  return (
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
      {children}
    </View>
  );
}

function Caption({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <View style={styles.caption}>
      <Text style={styles.label} numberOfLines={1}>{label}</Text>
      {children}
    </View>
  );
}

export const SelectableTile = memo(function SelectableTile({
  item, index, tileStyle, photoId, thumb, disabled, selection, onPick,
}: TileProps & {
  selection: "checked" | "unchecked" | "unavailable";
  onPick: (key: string) => void;
}) {
  const { label, accessibilityLabel } = useTileLabels(item, index);
  const checked = selection === "checked";
  const unavailable = selection === "unavailable";
  const blocked = disabled || unavailable;
  const onPress = useCallback(() => onPick(downloadPhotoKey(item)), [item, onPick]);

  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled: blocked }}
      accessibilityLabel={accessibilityLabel}
      disabled={blocked}
      onPress={blocked ? undefined : onPress}
      style={({ pressed }) => [tileStyle, pressed && styles.pressed, unavailable && styles.unpickable]}
    >
      <Thumbnail photoId={photoId} thumb={thumb}>
        {unavailable ? null : (
          <View style={[styles.check, checked && styles.checkOn]} aria-hidden>
            {checked ? <Check size={16} color={colors.onPrimary} /> : null}
          </View>
        )}
      </Thumbnail>
      <Caption label={label} />
    </Pressable>
  );
});

type SharePhoto = (item: DownloadItem, index: number, anchor?: ShareAnchor) => Promise<void>;

export const DeliveryTile = memo(function DeliveryTile({
  item, index, tileStyle, photoId, thumb, disabled, sharing, container, onOpen, onShare,
}: TileProps & {
  sharing: boolean;
  container: RefObject<View | null>;
  onOpen: (item: DownloadItem) => Promise<void>;
  onShare?: SharePhoto;
}) {
  const { label, accessibilityLabel, t } = useTileLabels(item, index);
  const onPress = useCallback(() => void onOpen(item), [item, onOpen]);

  return (
    <View style={tileStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        accessibilityLabel={accessibilityLabel}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => pressed && styles.pressed}
      >
        <Thumbnail photoId={photoId} thumb={thumb} />
        <Caption label={label}>
          <ExternalLink size={20} color={colors.foreground} strokeWidth={1.25} />
        </Caption>
      </Pressable>
      {onShare ? (
        <ShareButton
          item={item}
          index={index}
          label={t("download.share.photo", { number: index + 1 })}
          disabled={disabled}
          preparing={sharing}
          container={container}
          onShare={onShare}
        />
      ) : null}
    </View>
  );
});

const ShareButton = memo(function ShareButton({
  item, index, label, disabled, preparing, container, onShare,
}: {
  item: DownloadItem;
  index: number;
  label: string;
  disabled: boolean;
  preparing: boolean;
  container: RefObject<View | null>;
  onShare: SharePhoto;
}) {
  const button = useRef<View>(null);

  function onPress() {
    if (Platform.OS !== "ios" || !Platform.isPad) {
      void onShare(item, index);
      return;
    }
    const containerView = container.current;
    if (!containerView) return;
    const buttonView = button.current;
    if (!buttonView) {
      void onShare(item, index);
      return;
    }
    let shared = false;
    function share(anchor?: ShareAnchor) {
      if (shared || container.current !== containerView) return;
      shared = true;
      void onShare(item, index, anchor);
    }

    // Las medidas de la ventana incluyen el desplazamiento. El ancla usa el origen del modal.
    containerView.measureInWindow((left, top) => {
      if (shared || container.current !== containerView) return;
      if (button.current !== buttonView) {
        share();
        return;
      }
      buttonView.measureInWindow((x, y, width, height) => {
        const anchor = button.current === buttonView && width > 0 && height > 0
          ? { x: x - left, y: y - top, width, height }
          : undefined;
        share(anchor);
      });
    });
    // La vista puede desaparecer antes de que el nativo devuelva la medida.
    if (!shared) requestAnimationFrame(() => share());
  }

  return (
    <Pressable
      ref={button}
      collapsable={false}
      accessibilityRole="button"
      accessibilityState={{ disabled, busy: preparing }}
      accessibilityLabel={label}
      disabled={disabled}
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
});

const styles = StyleSheet.create({
  thumb: { aspectRatio: DOWNLOAD_PHOTO_ASPECT_RATIO, backgroundColor: colors.surface },
  thumbImage: { flex: 1 },
  caption: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    height: DOWNLOAD_PHOTO_CAPTION_HEIGHT,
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
