import { useCallback, useRef } from "react";
import { RefreshControl, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import { useTranslation } from "react-i18next";
import { Share2 } from "lucide-react-native";

import { getSelection, type SelectionPhoto } from "@/api/studio";
import { PhotoCodeLabel } from "@/components/photo-code-label";
import { StatusDot } from "@/components/protected-line";
import { IconButton, LoadingState, MessageState, ScreenHeader } from "@/components/studio/ui";
import { formatDateTime } from "@/lib/studio/format";
import { shareStudioContent } from "@/lib/studio/share";
import { useErrorText, useResource } from "@/lib/studio/use-resource";
import { useLayout } from "@/lib/layout";
import { colors, fonts, fontSize, radius, spacing } from "@/lib/theme";

/**
 * La selección del cliente con miniaturas, código, archivo y nota. Desde
 * aquí se comparte la lista de archivos para buscarlos en Lightroom.
 */
export default function StudioSelectionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const errorText = useErrorText();
  const { columns } = useLayout();
  const { width } = useWindowDimensions();
  const { data, error, loading, refreshing, reload, refresh } = useResource(
    () => getSelection(id),
    id,
  );
  // Las miniaturas firmadas duran ~2 h: si una falla, se pide la selección
  // otra vez (una sola vez por carga).
  const renewed = useRef(false);
  const onImageError = useCallback(() => {
    if (renewed.current) return;
    renewed.current = true;
    void refresh();
  }, [refresh]);

  const photos = data?.photos ?? [];
  const gap = spacing.sm;
  const tile = Math.floor((width - spacing.lg * 2 - gap * (columns - 1)) / columns);

  const shareList = useCallback(() => {
    if (!data) return;
    const lines = data.photos.map((p) =>
      // El RAW primero: es lo que se busca en Lightroom para editar.
      [p.rawFilename ?? p.filename, p.note ? `— ${p.note}` : ""]
        .filter(Boolean)
        .join(" "),
    );
    void shareStudioContent(`${data.gallery.title}\n\n${lines.join("\n")}`, data.gallery.title);
  }, [data]);

  const header = (
    <ScreenHeader
      title={t("studio.selection.title")}
      subtitle={data?.gallery.title}
      back
      right={
        photos.length > 0 ? (
          <IconButton icon={Share2} label={t("studio.selection.shareList")} onPress={shareList} />
        ) : null
      }
    />
  );

  if (loading) {
    return (
      <View style={styles.root}>
        {header}
        <LoadingState />
      </View>
    );
  }
  if (!data) {
    return (
      <View style={styles.root}>
        {header}
        <MessageState
          title={t("studio.errors.loadTitle")}
          body={errorText(error)}
          actionLabel={t("studio.common.retry")}
          onAction={() => void reload()}
        />
      </View>
    );
  }

  const { selection, clientNote } = data.gallery;
  const submitted = selection.state === "submitted";

  const summary = (
    <View style={styles.summary}>
      <View style={styles.summaryLine}>
        {submitted ? <StatusDot /> : null}
        <Text style={styles.summaryText}>
          {submitted && selection.submittedAt
            ? t("studio.selection.submittedOn", { date: formatDateTime(selection.submittedAt) })
            : t("studio.selection.notSubmitted")}
        </Text>
      </View>
      <Text style={styles.count}>{t("studio.activity.favoritesCount", { count: selection.count })}</Text>
      {clientNote ? (
        <Text style={styles.clientNote}>
          {t("studio.gallery.clientNote")}: {clientNote}
        </Text>
      ) : null}
    </View>
  );

  return (
    <View style={styles.root}>
      <FlashList
        data={photos}
        numColumns={columns}
        keyExtractor={(p) => p.photoId}
        ListHeaderComponent={
          <View>
            {header}
            {summary}
          </View>
        }
        ListEmptyComponent={
          <MessageState title={t("studio.selection.emptyTitle")} body={t("studio.selection.empty")} />
        }
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.foreground} />
        }
        renderItem={({ item, index }) => (
          <SelectionTile
            photo={item}
            size={tile}
            first={index % columns === 0}
            gap={gap}
            onError={onImageError}
          />
        )}
      />
    </View>
  );
}

function SelectionTile({
  photo,
  size,
  first,
  gap,
  onError,
}: {
  photo: SelectionPhoto;
  size: number;
  first: boolean;
  gap: number;
  onError: () => void;
}) {
  const { t } = useTranslation();
  const file = photo.rawFilename ?? photo.filename;
  return (
    <View
      style={[styles.tile, { width: size, marginLeft: first ? spacing.lg : gap }]}
      accessible
      accessibilityLabel={[t("gallery.photoCode", { code: photo.code }), file, photo.note]
        .filter(Boolean)
        .join(". ")}
    >
      <Image
        source={photo.thumbUrl ? { uri: photo.thumbUrl, cacheKey: `studio-${photo.photoId}` } : null}
        cachePolicy="memory-disk"
        recyclingKey={photo.photoId}
        contentFit="cover"
        transition={140}
        onError={onError}
        style={[styles.image, { width: size, height: size }]}
      />
      <View aria-hidden style={styles.caption}>
        <PhotoCodeLabel
          code={photo.code}
          width={size}
          fontSize={fontSize.xs}
          letterSpacing={0.4}
          style={styles.code}
        />
        <Text style={styles.file} numberOfLines={1}>
          {file}
        </Text>
        {photo.note ? (
          <Text style={styles.photoNote} numberOfLines={3}>
            {photo.note}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  summary: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    gap: 4,
    borderTopWidth: 1,
    borderTopColor: colors.foreground,
  },
  summaryLine: { flexDirection: "row", alignItems: "center", gap: 8 },
  summaryText: { fontFamily: fonts.sansSemibold, fontSize: fontSize.sm, color: colors.foreground },
  count: { fontFamily: fonts.sans, fontSize: fontSize.sm, color: colors.muted },
  clientNote: { fontFamily: fonts.sans, fontSize: fontSize.sm, lineHeight: 22, color: colors.foreground },
  tile: { marginBottom: spacing.md, gap: 6 },
  image: { backgroundColor: colors.surface, borderRadius: radius.sm },
  caption: { gap: 2 },
  code: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.xs,
    letterSpacing: 0.4,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  file: { fontFamily: fonts.sans, fontSize: 12, color: colors.muted },
  photoNote: { fontFamily: fonts.sans, fontSize: 12, lineHeight: 16, color: colors.foreground },
});
