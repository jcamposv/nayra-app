import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";

import { colors, fonts, fontSize, serifTracking, spacing } from "@/lib/theme";

type Props = {
  /** Título del fotógrafo tal cual; `null` = fotos sin sección. */
  title: string | null;
  count: number;
};

/** Alto fijo: masonry lo estima sin medir y la barra salta sin rebotes. */
export const SECTION_HEADER_HEIGHT = 64;

/** Cabecera de un momento en la grilla; ocupa todas las columnas. */
export const SectionHeader = memo(function SectionHeader({ title, count }: Props) {
  const { t } = useTranslation();
  return (
    <View style={styles.root} accessibilityRole="header">
      <Text style={styles.title} numberOfLines={1}>
        {title ?? t("sections.other")}
      </Text>
      <Text style={styles.count}>{t("sections.count", { count })}</Text>
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    height: SECTION_HEADER_HEIGHT,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
    // Alineado con el borde de las fotos (padding de la lista + del tile).
    paddingHorizontal: spacing.xs,
    paddingBottom: spacing.sm,
  },
  title: {
    flexShrink: 1,
    fontFamily: fonts.serif,
    fontSize: fontSize.lg,
    lineHeight: 26,
    letterSpacing: serifTracking(fontSize.lg),
    color: colors.foreground,
  },
  count: {
    fontFamily: fonts.sans,
    fontSize: fontSize.xs,
    lineHeight: 22,
    color: colors.muted,
    fontVariant: ["tabular-nums"],
  },
});
