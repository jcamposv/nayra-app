import { useEffect } from "react";
import { AccessibilityInfo, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as WebBrowser from "expo-web-browser";
import { useTranslation } from "react-i18next";

import { API_BASE } from "@/api/studio";
import { Button } from "@/components/button";
import { Logo } from "@/components/logo";
import { canLinkToBilling, planLockText } from "@/lib/studio/plan";
import { useStudio } from "@/lib/studio/studio-context";
import { colors, fonts, fontSize, serifTracking, spacing } from "@/lib/theme";

/**
 * El plan no incluye la app. Solo informa: el botón a la facturación aparece
 * en la web, no en iOS ni Android (ver `canLinkToBilling`). «Comprobar acceso»
 * vuelve a pedir `/me` y no llama a nada más. Con scroll: en un teléfono
 * pequeño y letra grande los botones no quedan fuera.
 */
export function PlanRequired() {
  const { t } = useTranslation();
  const { me, reload, signOut } = useStudio();
  const text = planLockText(me);
  const title = t(text.title);
  const body = t(text.body);
  const billing = canLinkToBilling(Platform.OS);

  // La causa puede llegar con la pantalla ya puesta. En Android lo anuncia la
  // región viva; en iOS hay que decirlo.
  useEffect(() => {
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(`${title}. ${body}`);
  }, [title, body]);

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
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
          <Button
            label={t("studio.plan.recheck")}
            variant={billing ? "ghost" : "primary"}
            onPress={() => void reload()}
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
