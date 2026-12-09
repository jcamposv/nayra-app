import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { ChevronRight, Download, Eye, Heart, KeyRound, type LucideIcon } from "lucide-react-native";

import { CoverThumb } from "@/components/cover-thumb";
import { StatusDot } from "@/components/protected-line";
import type { StudioGallery } from "@/api/studio";
import { formatDateTime } from "@/lib/studio/format";
import { colors, fonts, fontSize, spacing } from "@/lib/theme";

/** Lado de la portada: fijo, la fila mide lo mismo con o sin imagen. */
const COVER_SIZE = 64;

function Stat({ icon: Icon, value }: { icon: LucideIcon; value: number }) {
  return (
    <View style={styles.stat}>
      <Icon size={16} color={colors.muted} strokeWidth={1.5} />
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

/** Texto del estado de la selección: «Enviada · 3 dic», «12 de 30», «Sin elegir». */
export function useSelectionLabel() {
  const { t } = useTranslation();
  return (selection: StudioGallery["selection"]) => {
    if (selection.state === "submitted") {
      return selection.submittedAt
        ? t("studio.selection.submittedOn", { date: formatDateTime(selection.submittedAt) })
        : t("studio.selection.submitted");
    }
    if (selection.state === "in_progress") {
      return selection.limit
        ? t("studio.selection.progressLimit", { count: selection.count, limit: selection.limit })
        : t("studio.selection.progress", { count: selection.count });
    }
    return t("studio.selection.none");
  };
}

/** Fila de la lista de galerías con su actividad. */
export const GalleryRow = memo(function GalleryRow({
  gallery,
  onOpen,
}: {
  gallery: StudioGallery;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const selectionLabel = useSelectionLabel();
  const submitted = gallery.selection.state === "submitted";
  const status = t(`studio.galleryStatus.${gallery.status}`, { defaultValue: gallery.status });
  const a11y = [
    gallery.title,
    gallery.clientName,
    status,
    selectionLabel(gallery.selection),
    t("studio.activity.viewsCount", { count: gallery.activity.views }),
    t("studio.activity.favoritesCount", { count: gallery.selection.count }),
    t("studio.activity.downloadsCount", { count: gallery.activity.downloads }),
    t("studio.activity.activeCodesCount", { count: gallery.activity.activeCodes }),
  ]
    .filter(Boolean)
    .join(". ");

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={() => onOpen(gallery.id)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <CoverThumb id={gallery.id} url={gallery.coverUrl} size={COVER_SIZE} />
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1}>
          {gallery.title}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {[gallery.clientName, status].filter(Boolean).join(" · ")}
        </Text>
        <View style={styles.selection}>
          {submitted ? <StatusDot /> : null}
          <Text style={[styles.selectionText, submitted && styles.selectionSubmitted]} numberOfLines={1}>
            {selectionLabel(gallery.selection)}
          </Text>
        </View>
        <View style={styles.stats} aria-hidden>
          <Stat icon={Eye} value={gallery.activity.views} />
          <Stat icon={Heart} value={gallery.selection.count} />
          <Stat icon={Download} value={gallery.activity.downloads} />
          <Stat icon={KeyRound} value={gallery.activity.activeCodes} />
        </View>
      </View>
      <ChevronRight size={24} color={colors.foreground} strokeWidth={1.25} />
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  pressed: { backgroundColor: colors.surface },
  text: { flex: 1, gap: 4 },
  title: { fontFamily: fonts.sansSemibold, fontSize: fontSize.md, color: colors.foreground },
  meta: { fontFamily: fonts.sans, fontSize: fontSize.xs, color: colors.muted },
  selection: { flexDirection: "row", alignItems: "center", gap: 6 },
  selectionText: { fontFamily: fonts.sans, fontSize: fontSize.sm, color: colors.muted, flexShrink: 1 },
  selectionSubmitted: { fontFamily: fonts.sansSemibold, color: colors.foreground },
  stats: { flexDirection: "row", gap: spacing.md, marginTop: 2 },
  stat: { flexDirection: "row", alignItems: "center", gap: 4 },
  statValue: {
    fontFamily: fonts.sansMedium,
    fontSize: fontSize.xs,
    color: colors.muted,
    fontVariant: ["tabular-nums"],
  },
});
