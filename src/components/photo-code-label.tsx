import { StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";

import { fitPhotoCode, splitPhotoCode } from "@/lib/photo-code";

type Props = {
  code: string;
  /** Ancho disponible en px para todo el código. */
  width: number;
  fontSize: number;
  letterSpacing: number;
  style: StyleProp<TextStyle>;
};

/**
 * El código de una foto en una línea. El nombre base se encoge y se recorta
 * (por delante, ya en JS, y como red el sistema con su elipsis); el " · 2"
 * de un homónimo va en su propio Text que nunca se encoge, así queda a la
 * vista aunque la estimación de ancho falle (emoji unidos que la fuente
 * dibuja como varios glifos, fuentes de sustitución, web).
 */
export function PhotoCodeLabel({ code, width, fontSize, letterSpacing, style }: Props) {
  const { base, suffix } = splitPhotoCode(code);
  const suffixWidth = Array.from(suffix).length * (fontSize * 0.75 + letterSpacing);
  return (
    <View style={styles.row}>
      <Text style={[style, styles.base]} numberOfLines={1} ellipsizeMode="head">
        {fitPhotoCode(base, Math.max(0, width - suffixWidth), fontSize, letterSpacing)}
      </Text>
      {suffix ? (
        <Text style={[style, styles.suffix]} numberOfLines={1}>
          {/* Espacio duro: al empezar el Text, en la web se perdería. */}
          {suffix.replace(/^ /, "\u00a0")}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", minWidth: 0, maxWidth: "100%" },
  base: { flexShrink: 1, minWidth: 0 },
  suffix: { flexShrink: 0 },
});
