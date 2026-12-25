import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useTranslation } from "react-i18next";

import { colors, dark, fonts, fontSize, radius, spacing } from "@/lib/theme";

type Props = {
  text: string;
  /** Con esto el aviso ofrece «Reintentar». */
  onRetry: (() => void) | null;
  /** `dark` sobre el visor; `light` sobre la grilla. */
  tone?: "light" | "dark";
  /** Posición: cada pantalla lo ancla sobre su propia barra. */
  style?: StyleProp<ViewStyle>;
};

/** Aviso del corazón (ver `useFavoriteToggle`). */
export function FavoriteNotice({ text, onRetry, tone = "light", style }: Props) {
  const { t } = useTranslation();
  const isDark = tone === "dark";
  return (
    <View
      style={[styles.box, isDark ? styles.boxDark : styles.boxLight, style]}
      accessibilityRole="alert"
      // Android lo lee al aparecer; en iOS lo anuncia `useFavoriteToggle`.
      accessibilityLiveRegion="polite"
      // Sin botón no intercepta toques: debajo sigue la foto o la grilla.
      pointerEvents={onRetry ? "auto" : "none"}
    >
      <Text style={[styles.text, isDark ? styles.textDark : styles.textLight]}>
        {text}
      </Text>
      {onRetry ? (
        <Pressable
          accessibilityRole="button"
          onPress={onRetry}
          hitSlop={12}
          style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
        >
          <Text
            style={[styles.retryText, isDark ? styles.textDark : styles.textLight]}
          >
            {t("gallery.retry")}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    position: "absolute",
    left: spacing.md,
    right: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.sm,
  },
  boxLight: { backgroundColor: colors.foreground },
  boxDark: {
    backgroundColor: dark.surface,
    borderWidth: 1,
    borderColor: dark.border,
  },
  text: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: fontSize.sm,
    lineHeight: 20,
  },
  textLight: { color: colors.onPrimary },
  textDark: { color: dark.foreground },
  retry: { minHeight: 24, justifyContent: "center" },
  retryText: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    textDecorationLine: "underline",
  },
  pressed: { opacity: 0.6 },
});
