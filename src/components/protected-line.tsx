import { memo } from "react";
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useTranslation } from "react-i18next";

import { NayraIcon } from "@/components/logo";
import { colors, dark, fonts, fontSize } from "@/lib/theme";

/** Punto de estado de 7px: el único uso del ámbar fuera del logo. */
export const StatusDot = memo(function StatusDot() {
  return <View style={styles.dot} />;
});

type Props = {
  /** Texto de la línea; por defecto «Galería privada · protegida por Nayra». */
  text?: string;
  /** Con el ícono pequeño de Nayra al final. */
  withIcon?: boolean;
  tone?: "light" | "dark";
  align?: "center" | "start";
  style?: StyleProp<ViewStyle>;
};

/**
 * Línea de estado con el punto ámbar: «Galería privada · protegida por
 * Nayra» o el aviso de capturas bloqueadas.
 */
export const ProtectedLine = memo(function ProtectedLine({
  text,
  withIcon = false,
  tone = "light",
  align = "center",
  style,
}: Props) {
  const { t } = useTranslation();
  const isDark = tone === "dark";
  return (
    <View
      accessible
      style={[styles.row, align === "start" && styles.start, style]}
    >
      <View style={styles.dotBox}>
        <StatusDot />
      </View>
      <Text
        style={[
          styles.text,
          align === "start" && styles.textStart,
          { color: isDark ? dark.muted : colors.muted },
        ]}
      >
        {text ?? t("gallery.protected")}
      </Text>
      {withIcon ? (
        <NayraIcon size={16} variant={isDark ? "inverse" : "default"} />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  start: { justifyContent: "flex-start", alignItems: "flex-start" },
  // Alto de una línea de texto: con varias líneas el punto queda con la
  // primera y no flotando en el centro del bloque.
  dotBox: { height: 18, justifyContent: "center" },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.amber,
  },
  text: {
    fontFamily: fonts.sans,
    fontSize: fontSize.xs,
    lineHeight: 18,
    textAlign: "center",
    flexShrink: 1,
  },
  textStart: { textAlign: "left", flex: 1 },
});
