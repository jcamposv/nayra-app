import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { ChevronRight, Heart, KeyRound, Share2 } from "lucide-react-native";

import { getGallery } from "@/api/studio";
import { StatusDot } from "@/components/protected-line";
import { useSelectionLabel } from "@/components/studio/gallery-row";
import {
  ActionRow,
  InfoRow,
  LoadingState,
  MessageState,
  ScreenHeader,
  Section,
} from "@/components/studio/ui";
import { formatDate, formatDateTime } from "@/lib/studio/format";
import { useErrorText, useResource } from "@/lib/studio/use-resource";
import { colors, fonts, fontSize, spacing } from "@/lib/theme";

/** Una galería: su actividad, la selección y los atajos para entregar. */
export default function StudioGalleryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const errorText = useErrorText();
  const selectionLabel = useSelectionLabel();
  const { data, error, loading, refreshing, reload, refresh } = useResource(
    () => getGallery(id),
    id,
  );
  const gallery = data?.gallery;

  if (loading) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t("studio.gallery.title")} back />
        <LoadingState />
      </View>
    );
  }
  if (!gallery) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t("studio.gallery.title")} back />
        <MessageState
          title={t("studio.errors.loadTitle")}
          body={errorText(error)}
          actionLabel={t("studio.common.retry")}
          onAction={() => void reload()}
        />
      </View>
    );
  }

  const never = t("studio.activity.never");
  const submitted = gallery.selection.state === "submitted";
  const status = t(`studio.galleryStatus.${gallery.status}`, { defaultValue: gallery.status });

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.foreground} />
        }
      >
        <ScreenHeader
          title={gallery.title}
          subtitle={[gallery.clientName, status].filter(Boolean).join(" · ")}
          back
        />

        <View style={styles.body}>
          <Section title={t("studio.gallery.selection")}>
            <View style={styles.selectionLine}>
              {submitted ? <StatusDot /> : null}
              <Text style={[styles.selectionText, submitted && styles.selectionStrong]}>
                {selectionLabel(gallery.selection)}
              </Text>
            </View>
            {gallery.clientNote ? (
              <View style={styles.note}>
                <Text style={styles.noteLabel}>{t("studio.gallery.clientNote")}</Text>
                <Text style={styles.noteText}>{gallery.clientNote}</Text>
              </View>
            ) : null}
            <ActionRow
              icon={Heart}
              label={t("studio.gallery.viewSelection")}
              hint={t("studio.activity.favoritesCount", { count: gallery.selection.count })}
              onPress={() => router.push(`/studio/gallery/${gallery.id}/selection`)}
              right={<ChevronRight size={20} color={colors.foreground} strokeWidth={1.25} />}
            />
          </Section>

          <Section title={t("studio.gallery.deliver")}>
            <ActionRow
              icon={Share2}
              label={t("studio.share.title")}
              hint={t("studio.share.rowHint")}
              onPress={() => router.push(`/studio/gallery/${gallery.id}/share`)}
              right={<ChevronRight size={20} color={colors.foreground} strokeWidth={1.25} />}
            />
            <ActionRow
              icon={KeyRound}
              label={t("studio.codes.title")}
              hint={t("studio.activity.activeCodesCount", { count: gallery.activity.activeCodes })}
              onPress={() => router.push(`/studio/gallery/${gallery.id}/codes`)}
              right={<ChevronRight size={20} color={colors.foreground} strokeWidth={1.25} />}
            />
          </Section>

          <Section title={t("studio.gallery.activity")}>
            <InfoRow label={t("studio.activity.views")} value={gallery.activity.views} />
            <InfoRow
              label={t("studio.activity.lastView")}
              value={gallery.activity.lastViewedAt ? formatDateTime(gallery.activity.lastViewedAt) : never}
            />
            <InfoRow label={t("studio.activity.downloads")} value={gallery.activity.downloads} />
            <InfoRow
              label={t("studio.activity.lastDownload")}
              value={
                gallery.activity.lastDownloadAt
                  ? formatDateTime(gallery.activity.lastDownloadAt)
                  : gallery.activity.downloads > 0
                    ? "—"
                    : never
              }
            />
          </Section>

          <Section title={t("studio.gallery.details")}>
            <InfoRow
              label={t("studio.gallery.workflow")}
              value={t(`studio.workflow.${gallery.workflow}`, { defaultValue: gallery.workflow })}
            />
            <InfoRow label={t("studio.gallery.created")} value={formatDate(gallery.createdAt)} />
            {gallery.publishedAt ? (
              <InfoRow label={t("studio.gallery.published")} value={formatDate(gallery.publishedAt)} />
            ) : null}
            <InfoRow
              label={t("studio.gallery.expires")}
              value={gallery.expiresAt ? formatDate(gallery.expiresAt) : t("studio.gallery.noExpiry")}
            />
            {gallery.appOnly ? (
              <InfoRow label={t("studio.gallery.access")} value={t("studio.gallery.appOnly")} />
            ) : null}
          </Section>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingBottom: spacing.xl },
  body: { paddingHorizontal: spacing.lg, gap: spacing.xl },
  selectionLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  selectionText: { fontFamily: fonts.sans, fontSize: fontSize.md, color: colors.foreground },
  selectionStrong: { fontFamily: fonts.sansSemibold },
  note: {
    gap: 4,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  noteLabel: { fontFamily: fonts.sansSemibold, fontSize: fontSize.xs, color: colors.muted },
  noteText: { fontFamily: fonts.sans, fontSize: fontSize.sm, lineHeight: 22, color: colors.foreground },
});
