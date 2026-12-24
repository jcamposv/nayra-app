import { Component, memo, type ReactNode } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";

import { Notice, Section } from "@/components/studio/ui";
import { formatDate, formatDateTime } from "@/lib/studio/format";
import { studioAlert } from "@/lib/studio/studio-alert";
import {
  todayDestination,
  todayWhatsAppLink,
  type TodayAction,
  type TodayState,
} from "@/lib/studio/today";
import { formatMoney } from "@/lib/studio/money";
import { colors, fonts, fontSize, spacing } from "@/lib/theme";

function TodayActionRow({ action, timeZone }: { action: TodayAction; timeZone: string }) {
  const { t, i18n } = useTranslation();
  const destination = todayDestination(action);
  const whatsApp = todayWhatsAppLink(action.whatsappUrl);
  const values = {
    date: action.kind === "expiring"
      ? formatDate(action.expiresAt, timeZone)
      : action.kind === "conversation" ? formatDateTime(action.lastInboundAt, timeZone) : "",
    amount: action.kind === "balance"
      ? formatMoney(action.dueCents, action.currency, i18n.language)
      : "",
  };
  const detail = [
    action.clientName === action.title ? null : action.clientName,
    t(`studio.today.${action.kind}`, values),
  ].filter(Boolean).join(" · ");
  function openWhatsApp() {
    if (!whatsApp) return;
    void Linking.openURL(whatsApp).catch(() => {
      console.warn("No se pudo abrir el enlace de WhatsApp");
      studioAlert("WhatsApp", t("studio.today.whatsappError"), t("studio.common.close"), () => {});
    });
  }

  return (
    <View style={styles.row}>
      <Text style={styles.title}>{action.title}</Text>
      <Text style={styles.detail}>{detail}</Text>
      {action.kind === "conversation" && !whatsApp ? (
        <Text style={styles.detail}>{t("studio.today.conversationUnavailable")}</Text>
      ) : null}
      <View style={styles.actions}>
        {destination ? (
          <TodayButton
            label={t(action.kind === "balance" ? "studio.today.openAppointment" : "studio.today.openGallery")}
            context={action.title}
            onPress={() => router.push(destination)}
          />
        ) : null}
        {whatsApp ? (
          <TodayButton
            label={t("studio.today.whatsapp")}
            context={action.title}
            hint={t("studio.today.whatsappHint")}
            onPress={openWhatsApp}
          />
        ) : null}
      </View>
    </View>
  );
}

function TodayButton({ label, context, hint, onPress, disabled = false }: {
  label: string;
  context?: string;
  hint?: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={context ? `${label}, ${context}` : label}
      accessibilityHint={hint}
      accessibilityState={{ disabled, busy: disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, (pressed || disabled) && styles.pressed]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export const TodayCard = memo(function TodayCard({ state, timeZone, loading, onRetry }: {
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
    : state.outdated ? t("studio.today.outdated") : state.data.incomplete ? t("studio.today.partial") : null;

  return (
    <Section title={t("studio.today.title")} style={styles.card}>
      {actions.map((action) => (
        <TodayActionRow key={`${action.kind}:${action.id}`} action={action} timeZone={timeZone} />
      ))}
      {warning ? (
        <View style={styles.warning}>
          <Notice text={warning} announce />
          <TodayButton label={t("studio.common.retry")} onPress={onRetry} disabled={loading} />
        </View>
      ) : null}
    </Section>
  );
});

export class TodayCardBoundary extends Component<
  { children: ReactNode; result: TodayState },
  { failed: boolean; result: TodayState }
> {
  state = { failed: false, result: this.props.result };

  static getDerivedStateFromProps(props: { result: TodayState }, state: { result: TodayState }) {
    return props.result === state.result ? null : { failed: false, result: props.result };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    const name = error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(error.name) ? error.name : "Error";
    console.warn("No se pudo mostrar Qué hacer hoy", name);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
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
