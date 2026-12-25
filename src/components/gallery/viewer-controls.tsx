import { memo } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Heart } from "lucide-react-native";

import { colors, dark, fonts, radius, spacing } from "@/lib/theme";

/**
 * Desde esta escala de letra (iOS AX3 en adelante) la etiqueta ya no cabe
 * entre los dos botones sin partir palabras: el corazón pasa a su propia fila.
 */
export const STACKED_FROM_FONT_SCALE = 2.2;

type Props = {
  canPrev: boolean;
  canNext: boolean;
  /** `null`: sin corazón (selección enviada o galería de solo entrega). */
  favorite: boolean | null;
  onPrev: () => void;
  onNext: () => void;
  onFavorite: () => void;
};

/**
 * Controles del visor: anterior, favorita y siguiente. Van fuera de la foto y
 * siempre visibles: pasar no depende del gesto.
 */
export const ViewerControls = memo(function ViewerControls({
  canPrev,
  canNext,
  favorite,
  onPrev,
  onNext,
  onFavorite,
}: Props) {
  const { t } = useTranslation();
  const { fontScale } = useWindowDimensions();
  const stacked = favorite !== null && fontScale >= STACKED_FROM_FONT_SCALE;

  const prev = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("gallery.prev")}
      accessibilityState={{ disabled: !canPrev }}
      disabled={!canPrev}
      onPress={onPrev}
      style={({ pressed }) => [
        styles.navButton,
        pressed && styles.pressed,
        !canPrev && styles.disabled,
      ]}
    >
      <ChevronLeft size={24} color={dark.foreground} strokeWidth={1.25} />
    </Pressable>
  );
  const next = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("gallery.next")}
      accessibilityState={{ disabled: !canNext }}
      disabled={!canNext}
      onPress={onNext}
      style={({ pressed }) => [
        styles.navButton,
        pressed && styles.pressed,
        !canNext && styles.disabled,
      ]}
    >
      <ChevronRight size={24} color={dark.foreground} strokeWidth={1.25} />
    </Pressable>
  );
  const label = t(favorite ? "gallery.unselect" : "gallery.select");
  const heart =
    favorite === null ? null : (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: favorite }}
        onPress={onFavorite}
        style={({ pressed }) => [
          styles.heartButton,
          stacked ? styles.heartStacked : styles.heartInline,
          pressed && styles.pressed,
        ]}
      >
        <View style={[styles.heartDisc, favorite && styles.heartDiscSelected]}>
          <Heart
            size={16}
            strokeWidth={1.5}
            color={favorite ? colors.wine : dark.foreground}
            fill={favorite ? colors.wine : "transparent"}
          />
        </View>
        <Text style={styles.heartLabel}>{label}</Text>
      </Pressable>
    );

  // Letra muy grande: el corazón a todo el ancho, con el disco encima, y los
  // botones de pasar en su fila debajo.
  if (stacked) {
    return (
      <View style={styles.stack}>
        {heart}
        <View style={styles.navRow}>
          {prev}
          {next}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.row}>
      {prev}
      {heart ?? <View style={styles.space} />}
      {next}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  stack: { gap: spacing.sm },
  navRow: { flexDirection: "row", justifyContent: "space-between" },
  space: { flex: 1 },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.35 },
  navButton: {
    width: 52,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: dark.border,
    backgroundColor: dark.surface,
  },
  heartButton: {
    alignItems: "center",
    justifyContent: "center",
    // Con letra grande la etiqueta pasa a dos líneas y el botón crece.
    minHeight: 52,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: dark.border,
    backgroundColor: dark.surface,
  },
  heartInline: { flex: 1, flexDirection: "row", gap: 12 },
  heartStacked: { gap: spacing.sm },
  heartDisc: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
  },
  heartDiscSelected: { backgroundColor: colors.canvas },
  heartLabel: {
    flexShrink: 1,
    fontFamily: fonts.sansSemibold,
    color: dark.foreground,
    fontSize: 16,
    textAlign: "center",
  },
});
