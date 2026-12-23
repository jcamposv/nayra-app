import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useTranslation } from "react-i18next";

import { API_BASE } from "@/api/studio";
import { Notice, Section } from "@/components/studio/ui";
import { formatDate, formatDateTime } from "@/lib/studio/format";
import { studioAlert } from "@/lib/studio/studio-alert";
import {
  formatTodayBalance,
  todayDestination,
  todayWhatsAppLink,
  type TodayAction,
  type TodayState,
} from "@/lib/studio/today";
import { colors, fonts, fontSize, spacing } from "@/lib/theme";

function TodayActionRow({ action, timeZone }: { action: TodayAction; timeZone: string }) {
  const { t, i18n } = useTranslation();
  const destination = todayDestination(action, timeZone);
  const whatsApp = todayWhatsAppLink(action.whatsappUrl);
  const values = {
    date: action.kind === "expiring"
      ? formatDate(action.expiresAt, timeZone)
      : action.kind === "conversation" ? formatDateTime(action.lastInboundAt, timeZone) : "",
    amount: action.kind === "balance"
      ? formatTodayBalance(action.dueCents, action.currency, i18n.language)
      : "",
  };
  const detail = [
    action.clientName === action.title ? null : action.clientName,
    t(`studio.today.${action.kind}`, values),
  ].filter(Boolean).join(" · ");
  const openLabel = t(action.kind === "balance"
    ? "studio.today.openFinance"
    : action.kind === "conversation" ? "studio.today.openConversation" : "studio.today.openGallery");

  function open() {
    if (destination.web) {
      void WebBrowser.openBrowserAsync(`${API_BASE}${destination.path}`).catch(() => {
        studioAlert(openLabel, t("errors.generic"), t("studio.common.close"), () => {});
      });
    } else {
      router.push(destination.path);
    }
  }

  function openWhatsApp() {
    if (!whatsApp) return;
    void Linking.openURL(Platform.OS === "web" ? whatsApp.web : whatsApp.native).catch(() => {
      studioAlert("WhatsApp", t("studio.today.whatsappError"), t("studio.common.close"), () => {});
    });
  }

  return (
    <View style={styles.row}>
      <Text style={styles.title}>{action.title}</Text>
      <Text style={styles.detail}>{detail}</Text>
      <View style={styles.actions}>
        <TodayButton label={openLabel} context={action.title} onPress={open} />
        {whatsApp ? (
          <TodayButton label="WhatsApp" context={action.title} onPress={openWhatsApp} />
        ) : null}
      </View>
    </View>
  );
}

function TodayButton({ label, context, onPress, disabled = false }: {
  label: string;
  context?: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={context ? `${label}, ${context}` : label}
      accessibilityState={{ disabled, busy: disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, (pressed || disabled) && styles.pressed]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export function TodayCard({ state, timeZone, loading, onRetry }: {
  state: TodayState | undefined;
  timeZone: string;
  loading: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  if (!state || state.kind === "hidden") return null;

  const actions = state.kind === "ready" ? state.data.actions : [];
  const warning = state.kind === "failed"
    ? t("studio.today.failed")
    : state.data.incomplete ? t("studio.today.partial") : null;

  return (
    <Section title={t("studio.today.title")} style={styles.card}>
      {actions.map((action) => (
        <TodayActionRow key={`${action.kind}:${action.id}`} action={action} timeZone={timeZone} />
      ))}
      {warning ? (
        <View style={styles.warning}>
          <Notice text={warning} />
          <TodayButton label={t("studio.common.retry")} onPress={onRetry} disabled={loading} />
        </View>
      ) : null}
    </Section>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: spacing.lg, marginBottom: spacing.lg },
  row: {
    paddingTop: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  title: { fontFamily: fonts.sansSemibold, fontSize: fontSize.md, color: colors.foreground },
  detail: { fontFamily: fonts.sans, fontSize: fontSize.sm, color: colors.muted, marginTop: spacing.xs },
  actions: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.md },
  button: { minHeight: 44, minWidth: 44, maxWidth: "100%", alignSelf: "flex-start", justifyContent: "center" },
  buttonText: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    color: colors.foreground,
    textDecorationLine: "underline",
  },
  pressed: { opacity: 0.55 },
  warning: { paddingTop: spacing.sm },
});
