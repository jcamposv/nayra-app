import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as WebBrowser from "expo-web-browser";
import { useTranslation } from "react-i18next";

import { API_BASE } from "@/api/studio";
import { Button } from "@/components/button";
import { Logo } from "@/components/logo";
import { useLayout } from "@/lib/layout";
import { canLinkToBilling, planLockText } from "@/lib/studio/plan";
import { useStudio } from "@/lib/studio/studio-context";
import { colors, fonts, fontSize, serifTracking, spacing } from "@/lib/theme";

/**
 * Con letra de accesibilidad, «Comprobar» no cabe en una línea y iOS la parte.
 * A 2,5 veces cabe hasta en pantallas de 320 pt.
 */
const RECHECK_MAX_SCALE = 2.5;

/**
 * El plan no incluye la app. Solo informa: el botón a la facturación aparece
 * en la web, no en iOS ni Android (ver `canLinkToBilling`). «Comprobar acceso»
 * vuelve a pedir `/me`, no llama a nada más y, si sigue igual, lo dice. Con scroll: en un teléfono
 * pequeño y letra grande los botones no quedan fuera.
 */
export function PlanRequired() {
  const { t } = useTranslation();
  const { me, recheckPlan, signOut } = useStudio();
  const { contentWidth } = useLayout();
  const [checking, setChecking] = useState(false);
  /** El mensaje que había al comprobar y confirmarse que sigue sin acceso. */
  const [lockedAfter, setLockedAfter] = useState<string | null>(null);
  const text = planLockText(me);
  const title = t(text.title);
  const body = t(text.body);
  const billing = canLinkToBilling(Platform.OS);

  // La causa puede llegar con la pantalla ya puesta. Al abrirla, VoiceOver ya
  // la lee; en Android el cambio lo anuncia la región viva.
  const message = `${title}. ${body}`;
  const shown = useRef(message);
  useEffect(() => {
    if (shown.current === message) return;
    shown.current = message;
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message);
  }, [message]);

  // Si la causa cambió al comprobar, no es «nada cambió»: se anuncia solo la
  // nueva, sin un segundo aviso que la corte.
  const notice = lockedAfter === message ? t("studio.plan.stillLocked") : null;
  useEffect(() => {
    if (notice && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(notice);
  }, [notice]);

  async function recheck() {
    setChecking(true);
    setLockedAfter(null);
    const locked = await recheckPlan();
    setChecking(false);
    if (locked) setLockedAfter(message);
  }

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={[styles.content, { maxWidth: contentWidth }]}>
        <Logo size={32} />
        <View style={styles.message} accessibilityLiveRegion="polite">
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          <Text style={styles.body}>{body}</Text>
        </View>
        <View style={styles.actions}>
          {billing ? (
            <Button
              label={t("studio.plan.upgrade")}
              onPress={() => void WebBrowser.openBrowserAsync(me?.plan.upgradeUrl ?? API_BASE)}
            />
          ) : null}
          {/* La región existe siempre: TalkBack anuncia lo que aparece dentro. */}
          <View accessibilityLiveRegion="polite">
            {notice ? <Text style={styles.body}>{notice}</Text> : null}
          </View>
          <Button
            label={t("studio.plan.recheck")}
            variant={billing ? "ghost" : "primary"}
            loading={checking}
            maxFontSizeMultiplier={RECHECK_MAX_SCALE}
            onPress={() => void recheck()}
          />
          <Button label={t("studio.settings.signOut")} variant="ghost" onPress={() => void signOut()} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: {
    flexGrow: 1,
    width: "100%",
    alignSelf: "center",
    justifyContent: "center",
    padding: spacing.lg,
    gap: spacing.md,
  },
  message: { gap: spacing.md, marginTop: spacing.sm },
  title: {
    fontFamily: fonts.serif,
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: serifTracking(28),
    color: colors.foreground,
  },
  body: { fontFamily: fonts.sans, fontSize: fontSize.sm, lineHeight: 22, color: colors.muted },
  actions: { gap: spacing.sm, marginTop: spacing.md },
});
