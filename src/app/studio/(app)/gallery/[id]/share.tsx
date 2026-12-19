import { useCallback } from "react";
import { Linking, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";

import { API_BASE, getShare, type Share as ShareInfo } from "@/api/studio";
import { Button } from "@/components/button";
import { QrCode } from "@/components/studio/qr-code";
import { LoadingState, MessageState, Notice, ScreenHeader } from "@/components/studio/ui";
import { formatAccessCode, normalizeCode } from "@/lib/access-code";
import { confirmAction } from "@/lib/studio/confirm";
import { shareStudioContent } from "@/lib/studio/share";
import { useErrorText, useResource } from "@/lib/studio/use-resource";
import { useLayout } from "@/lib/layout";
import { colors, fonts, fontSize, spacing } from "@/lib/theme";

/**
 * Qué se comparte: el enlace web, o el código de la app si la galería solo
 * se ve en la app (`url: null`). El QR abre lo mismo: el enlace web, o el
 * enlace universal `/a/<código>` que abre la app con el código ya puesto.
 */
function target(share: ShareInfo): { qr: string | null; code: string | null } {
  if (share.url) return { qr: share.url, code: null };
  if (!share.appCode) return { qr: null, code: null };
  const code = normalizeCode(share.appCode);
  return { qr: API_BASE ? `${API_BASE}/a/${code}` : null, code: formatAccessCode(code) };
}

export default function StudioShareScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const errorText = useErrorText();
  const { contentWidth } = useLayout();
  const { data, error, loading, reload } = useResource(() => getShare(id), id);

  const message = useCallback(
    (share: ShareInfo) => {
      const { qr, code } = target(share);
      if (share.url) return t("studio.share.messageLink", { title: share.title, url: share.url });
      return t("studio.share.messageCode", { title: share.title, code, url: qr ?? "" });
    },
    [t],
  );

  /** Un borrador todavía no se abre: se avisa antes de mandarlo. */
  const confirmDraft = useCallback(
    (share: ShareInfo, send: () => void) => {
      if (share.published) {
        send();
        return;
      }
      confirmAction({
        title: t("studio.share.draftTitle"),
        message: t("studio.share.draftBody"),
        confirm: t("studio.share.sendAnyway"),
        cancel: t("studio.common.cancel"),
        onConfirm: send,
      });
    },
    [t],
  );

  const shareNative = useCallback(
    (share: ShareInfo) =>
      confirmDraft(share, () => {
        void shareStudioContent(message(share), share.title);
      }),
    [confirmDraft, message],
  );

  const shareWhatsApp = useCallback(
    (share: ShareInfo) =>
      confirmDraft(share, () => {
        // wa.me abre la app de WhatsApp si está instalada y si no, la web;
        // no hace falta declarar el esquema `whatsapp://` en el binario.
        const text = encodeURIComponent(message(share));
        Linking.openURL(`https://wa.me/?text=${text}`).catch((cause) =>
          console.warn("No se pudo abrir WhatsApp", cause),
        );
      }),
    [confirmDraft, message],
  );

  if (loading) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t("studio.share.title")} back />
        <LoadingState />
      </View>
    );
  }
  if (!data) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t("studio.share.title")} back />
        <MessageState
          title={t("studio.errors.loadTitle")}
          body={errorText(error)}
          actionLabel={t("studio.common.retry")}
          onAction={() => void reload()}
        />
      </View>
    );
  }

  const { qr, code } = target(data);
  const qrSize = Math.min(contentWidth - spacing.lg * 2, 280);

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        <ScreenHeader title={t("studio.share.title")} subtitle={data.title} back />
        <View style={[styles.body, { maxWidth: contentWidth }]}>
          {!data.published ? <Notice text={t("studio.share.draftBody")} /> : null}

          {qr ? (
            <View style={styles.qrBlock}>
              <QrCode value={qr} size={qrSize} label={t("studio.share.qrLabel", { title: data.title })} />
              <Text style={styles.qrHint}>{t("studio.share.qrHint")}</Text>
            </View>
          ) : null}

          {code ? (
            <View style={styles.codeBlock} accessible accessibilityLabel={`${t("studio.share.appCode")}: ${code}`}>
              <Text style={styles.codeLabel}>{t("studio.share.appCode")}</Text>
              <Text style={styles.code} selectable>
                {code}
              </Text>
              <Text style={styles.qrHint}>{t("studio.share.appOnlyHint")}</Text>
            </View>
          ) : data.url ? (
            <Text style={styles.url} selectable numberOfLines={2}>
              {data.url}
            </Text>
          ) : null}

          <View style={styles.actions}>
            <Button label={t("studio.share.whatsapp")} onPress={() => shareWhatsApp(data)} />
            <Button label={t("studio.share.more")} variant="ghost" onPress={() => shareNative(data)} />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingBottom: spacing.xl },
  body: { paddingHorizontal: spacing.lg, gap: spacing.lg, width: "100%", alignSelf: "center" },
  qrBlock: { alignItems: "center", gap: spacing.sm, paddingVertical: spacing.md },
  qrHint: {
    fontFamily: fonts.sans,
    fontSize: fontSize.sm,
    lineHeight: 22,
    color: colors.muted,
    textAlign: "center",
  },
  codeBlock: {
    alignItems: "center",
    gap: spacing.xs,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.foreground,
  },
  codeLabel: { fontFamily: fonts.sansSemibold, fontSize: fontSize.xs, color: colors.muted },
  code: {
    fontFamily: fonts.sansSemibold,
    fontSize: 28,
    letterSpacing: 2,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  url: { fontFamily: fonts.sans, fontSize: fontSize.sm, color: colors.muted, textAlign: "center" },
  actions: { gap: spacing.sm },
});
