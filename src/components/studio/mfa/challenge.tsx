import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { ChevronLeft } from "lucide-react-native";

import { RecoveryForm } from "@/components/studio/mfa/recovery-form";
import { TotpForm } from "@/components/studio/mfa/totp-form";
import { useLayout } from "@/lib/layout";
import { useStudio } from "@/lib/studio/studio-context";
import { colors, fonts, fontSize, serifTracking, spacing } from "@/lib/theme";

/**
 * Segundo paso del inicio de sesión (nayra #69): el código de la app de
 * autenticación o, sin el teléfono, el de recuperación. Volver cierra la
 * sesión a medias y regresa al inicio de sesión.
 */
export function MfaChallenge() {
  const { t } = useTranslation();
  const { cancelMfa } = useStudio();
  const { contentWidth, isTablet } = useLayout();
  const insets = useSafeAreaInsets();
  const [recovery, setRecovery] = useState(false);

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("studio.common.back")}
        onPress={() => void cancelMfa()}
        style={({ pressed }) => [styles.back, pressed && styles.pressed]}
      >
        <ChevronLeft size={24} color={colors.foreground} strokeWidth={1.25} />
      </Pressable>

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + spacing.md, maxWidth: contentWidth },
            isTablet && styles.centered,
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.heading}>
            <Text style={styles.title} accessibilityRole="header">
              {t(recovery ? "studio.mfa.recoveryTitle" : "studio.mfa.title")}
            </Text>
            <Text style={styles.hint}>
              {t(recovery ? "studio.mfa.recoveryHint" : "studio.mfa.hint")}
            </Text>
          </View>

          <View style={styles.form}>
            {/* `key`: al cambiar de vía, el campo y su error empiezan de cero. */}
            {recovery ? <RecoveryForm key="recovery" /> : <TotpForm key="totp" />}
            <Pressable
              accessibilityRole="button"
              onPress={() => setRecovery((value) => !value)}
              style={styles.link}
            >
              <Text style={styles.linkText}>
                {t(recovery ? "studio.mfa.useApp" : "studio.mfa.useRecovery")}
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  back: {
    width: 44,
    height: 44,
    marginLeft: spacing.xs,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.6 },
  content: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.md, width: "100%" },
  centered: { alignSelf: "center", justifyContent: "center" },
  heading: { gap: 12 },
  title: {
    fontFamily: fonts.serif,
    fontSize: 34,
    lineHeight: 38,
    letterSpacing: serifTracking(34),
    color: colors.foreground,
  },
  hint: { fontFamily: fonts.sans, fontSize: fontSize.md, lineHeight: 26, color: colors.muted },
  form: { gap: spacing.md, paddingTop: spacing.xl },
  link: { minHeight: 44, justifyContent: "center" },
  linkText: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    color: colors.foreground,
    textDecorationLine: "underline",
  },
});
