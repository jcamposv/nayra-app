import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react-native";

import { createDownloadCode, type CreatedDownloadCode } from "@/api/studio";
import { Button } from "@/components/button";
import { Chip, IconButton, Notice, ScreenHeader, Section, Segmented, ToggleRow } from "@/components/studio/ui";
import { formatDate } from "@/lib/studio/format";
import { shareStudioContent } from "@/lib/studio/share";
import { useErrorText } from "@/lib/studio/use-resource";
import { useLayout } from "@/lib/layout";
import { colors, fonts, fontSize, spacing } from "@/lib/theme";

const DAYS = [7, 30, 90, 365] as const;
const USES = [1, 3, 5, 10, null] as const;

/**
 * Crear un código de descarga. El código en claro solo llega en la
 * respuesta: se muestra una vez, con el botón de compartir a mano.
 */
export default function StudioNewCodeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const errorText = useErrorText();
  const { contentWidth } = useLayout();
  const [scope, setScope] = useState<"all" | "selected">("all");
  const [days, setDays] = useState<number>(30);
  const [uses, setUses] = useState<number | null>(3);
  const [sendEmail, setSendEmail] = useState(false);
  const [sendWhatsApp, setSendWhatsApp] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedDownloadCode | null>(null);

  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(`/studio/gallery/${id}/codes`);
  }, [id]);

  const submit = useCallback(async () => {
    setPending(true);
    setError(null);
    try {
      setCreated(
        await createDownloadCode(id, {
          scope,
          expiresInDays: days,
          maxUses: uses,
          sendEmail,
          sendWhatsApp,
        }),
      );
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setPending(false);
    }
  }, [id, scope, days, uses, sendEmail, sendWhatsApp, errorText]);

  const closeButton = <IconButton icon={X} label={t("studio.common.close")} onPress={close} />;

  if (created) {
    return (
      <View style={styles.root}>
        <ScrollView contentContainerStyle={styles.content}>
          <ScreenHeader title={t("studio.codes.createdTitle")} right={closeButton} />
          <View style={[styles.body, { maxWidth: contentWidth }]}>
            <View
              style={styles.codeBlock}
              accessible
              accessibilityLabel={`${t("studio.codes.codeLabel")}: ${created.code.split("").join(" ")}`}
            >
              <Text style={styles.code} selectable>
                {created.code}
              </Text>
              <Text style={styles.meta}>
                {t("studio.codes.expiresOn", { date: formatDate(created.expiresAt) })}
              </Text>
            </View>
            <Notice text={t("studio.codes.onlyOnce")} />
            {created.noticeHeld ? <Notice text={t("studio.codes.noticeHeld")} /> : null}
            <Button
              label={t("studio.codes.shareCode")}
              onPress={() => void shareStudioContent(t("studio.codes.shareMessage", { code: created.code }))}
            />
            <Button label={t("studio.common.done")} variant="ghost" onPress={close} />
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ScreenHeader title={t("studio.codes.new")} right={closeButton} />
        <View style={[styles.body, { maxWidth: contentWidth }]}>
          <Section title={t("studio.codes.scope")}>
            <View style={styles.pad}>
              <Segmented
                label={t("studio.codes.scope")}
                value={scope}
                onChange={setScope}
                options={[
                  { value: "all", label: t("studio.codes.scopeAll") },
                  { value: "selected", label: t("studio.codes.scopeSelected") },
                ]}
              />
              <Text style={styles.meta}>
                {t(scope === "all" ? "studio.codes.scopeAllHint" : "studio.codes.scopeSelectedHint")}
              </Text>
            </View>
          </Section>

          <Section title={t("studio.codes.usesLabel")}>
            <View style={[styles.chips, styles.pad]} accessibilityRole="radiogroup">
              {USES.map((value) => (
                <Chip
                  key={String(value)}
                  label={value === null ? t("studio.codes.unlimited") : String(value)}
                  selected={uses === value}
                  onPress={() => setUses(value)}
                />
              ))}
            </View>
          </Section>

          <Section title={t("studio.codes.expiresLabel")}>
            <View style={[styles.chips, styles.pad]} accessibilityRole="radiogroup">
              {DAYS.map((value) => (
                <Chip
                  key={value}
                  label={t("studio.codes.days", { count: value })}
                  selected={days === value}
                  onPress={() => setDays(value)}
                />
              ))}
            </View>
          </Section>

          <Section title={t("studio.codes.notify")}>
            <ToggleRow label={t("studio.codes.sendEmail")} value={sendEmail} onChange={setSendEmail} />
            <ToggleRow label={t("studio.codes.sendWhatsApp")} value={sendWhatsApp} onChange={setSendWhatsApp} />
          </Section>

          {error ? <Notice tone="error" text={error} /> : null}
          <Button
            label={pending ? t("studio.codes.creating") : t("studio.codes.create")}
            onPress={() => void submit()}
            loading={pending}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingBottom: spacing.xl },
  body: { paddingHorizontal: spacing.lg, gap: spacing.lg, width: "100%", alignSelf: "center" },
  pad: { paddingTop: spacing.md, gap: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  meta: { fontFamily: fonts.sans, fontSize: fontSize.sm, lineHeight: 22, color: colors.muted },
  codeBlock: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.foreground,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  code: {
    fontFamily: fonts.sansSemibold,
    fontSize: 30,
    letterSpacing: 2,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
    textAlign: "center",
  },
});
