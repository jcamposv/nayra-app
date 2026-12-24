import { memo } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { colors, fonts, radius, spacing } from "@/lib/theme";

type Props = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: "primary" | "ghost";
  style?: StyleProp<ViewStyle>;
  /** Tope de la letra, para etiquetas con una palabra que no cabe entera. */
  maxFontSizeMultiplier?: number;
};

/** Pressable y no TouchableOpacity: es la API vigente y respeta el feedback
 *  nativo de cada plataforma. */
export const Button = memo(function Button({
  label,
  onPress,
  disabled = false,
  loading = false,
  variant = "primary",
  style,
  maxFontSizeMultiplier,
}: Props) {
  const isPrimary = variant === "primary";
  return (
    <Pressable
      accessibilityRole="button"
      // En carga el texto se cambia por el indicador: el nombre no se pierde.
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        isPrimary ? styles.primary : styles.ghost,
        pressed && styles.pressed,
        (disabled || loading) && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={isPrimary ? colors.onPrimary : colors.foreground} />
      ) : (
        <Text
          style={isPrimary ? styles.primaryLabel : styles.ghostLabel}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  base: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    // Con letra grande la etiqueta ocupa varias líneas.
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
  },
  primary: { backgroundColor: colors.primary },
  // Secundario: línea de 1px y texto en tinta, sin relleno.
  ghost: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: colors.border,
  },
  // Solo opacity: se compone en la GPU y no dispara layout.
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.4 },
  primaryLabel: {
    fontFamily: fonts.sansSemibold,
    color: colors.onPrimary,
    fontSize: 16,
    textAlign: "center",
  },
  ghostLabel: {
    fontFamily: fonts.sansSemibold,
    color: colors.foreground,
    fontSize: 16,
    textAlign: "center",
  },
});
