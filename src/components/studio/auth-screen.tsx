import { useState, type ReactNode } from "react";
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
import { KeyboardAwareScrollView, KeyboardProvider, KeyboardStickyView } from "react-native-keyboard-controller";

import { useLayout } from "@/lib/layout";
import { colors, fonts, fontSize, serifTracking, spacing } from "@/lib/theme";

/**
 * Armazón de las pantallas de entrada del fotógrafo (inicio de sesión y
 * segundo paso): volver, titular, y el formulario en un scroll que el teclado
 * no tapa.
 */
export function AuthScreen({
  title,
  hint,
  onBack,
  backDisabled = false,
  top,
  androidFooter,
  children,
}: {
  title: string;
  hint: string;
  onBack: () => void;
  /** Mientras hay un envío en curso no se puede salir a medias. */
  backDisabled?: boolean;
  /** Encima del titular (el logo). */
  top?: ReactNode;
  androidFooter?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { contentWidth, isTablet } = useLayout();
  const insets = useSafeAreaInsets();

  const [footerHeight, setFooterHeight] = useState(0);
  const android = Platform.OS === "android";
  const AuthScrollView = android ? KeyboardAwareScrollView : ScrollView;
  const form = (
    <AuthScrollView
      style={styles.flex}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + spacing.md, maxWidth: contentWidth },
        isTablet && styles.centered,
      ]}
      keyboardShouldPersistTaps="handled"
      {...(android ? { bottomOffset: androidFooter ? footerHeight : spacing.md + 52, scrollsChildToFocus: false } : {})}
    >
      {top}
      <View style={[styles.heading, top ? styles.headingBelow : null]}>
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
      <View style={styles.form}>{children}</View>
    </AuthScrollView>
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("studio.common.back")}
        accessibilityState={{ disabled: backDisabled }}
        disabled={backDisabled}
        onPress={onBack}
        style={({ pressed }) => [
          styles.back,
          pressed && styles.pressed,
          backDisabled && styles.disabled,
        ]}
      >
        <ChevronLeft size={24} color={colors.foreground} strokeWidth={1.25} />
      </Pressable>

      {android ? (
        <KeyboardProvider>
          {form}
          {androidFooter ? (
            <KeyboardStickyView
              offset={{ opened: insets.bottom }}
              onLayout={({ nativeEvent }) => setFooterHeight(nativeEvent.layout.height)}
              style={[
                styles.footer,
                { paddingBottom: insets.bottom + spacing.sm, maxWidth: contentWidth },
              ]}
            >
              {androidFooter}
            </KeyboardStickyView>
          ) : null}
        </KeyboardProvider>
      ) : (
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.flex}>
          {form}
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

/** Enlace de texto bajo el formulario, con 44 px de alto para el dedo. */
export function AuthLink({
  label,
  onPress,
  role = "button",
  muted = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  role?: "button" | "link";
  muted?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.link, disabled && styles.disabled]}
    >
      <Text style={muted ? styles.linkMuted : styles.linkText}>{label}</Text>
    </Pressable>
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
  disabled: { opacity: 0.4 },
  content: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.md, width: "100%" },
  centered: { alignSelf: "center", justifyContent: "center" },
  footer: {
    width: "100%",
    alignSelf: "center",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.canvas,
  },
  heading: { gap: 12 },
  headingBelow: { paddingTop: spacing.xl },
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
  linkMuted: { fontFamily: fonts.sans, fontSize: fontSize.sm, color: colors.muted },
});
