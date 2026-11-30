import { memo } from "react";
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Svg, { Circle, G, Path, Rect } from "react-native-svg";

import { colors, dark, fonts } from "@/lib/theme";

/** Trazo del colibrí, el mismo de `src/components/shared/logo.tsx` en la web. */
const COLIBRI_PATH =
  "M 60.60 245.00 L 58.87 245.00 Q 59.48 217.64 72.57 193.33 Q 82.55 174.80 97.48 160.96 Q 114.88 144.84 120.48 139.23 C 124.79 134.90 130.08 128.43 131.94 122.46 A 1.16 1.16 0.0 0 0 130.51 121.00 Q 120.36 123.87 112.00 125.19 C 92.95 128.20 72.14 125.25 54.84 115.60 C 50.93 113.42 48.27 112.13 45.84 109.59 A 0.65 0.65 0.0 0 1 45.98 108.59 Q 48.65 107.00 52.03 106.03 Q 60.29 103.67 67.32 102.93 C 72.09 102.43 77.20 103.23 82.79 105.10 Q 85.86 106.14 88.80 106.43 A 0.07 0.07 0.0 0 0 88.84 106.30 C 83.43 103.50 75.63 101.33 69.62 98.25 Q 58.65 92.61 47.74 82.51 Q 26.71 63.03 17.34 34.84 Q 14.31 25.72 13.04 14.99 A 1.62 1.62 0.0 0 1 14.88 13.20 Q 16.35 13.42 17.96 14.29 Q 30.34 20.94 64.19 38.10 Q 70.68 41.39 78.84 45.93 C 89.72 51.96 99.97 58.04 109.53 65.72 Q 125.43 78.50 135.91 95.83 Q 145.66 111.96 146.86 130.74 C 147.29 137.46 145.91 144.36 144.38 151.54 A 0.34 0.33 -24.5 0 0 145.00 151.77 Q 153.39 137.07 152.55 120.51 C 151.72 104.41 143.23 89.64 133.79 77.56 A 2.90 2.89 32.4 0 1 133.24 75.12 Q 135.52 65.25 141.06 57.32 C 146.60 49.40 156.20 43.58 166.06 42.88 Q 174.66 42.27 181.22 44.75 Q 182.47 45.23 190.03 49.21 A 5.20 5.10 62.7 0 0 191.61 49.73 Q 195.18 50.29 199.00 49.50 Q 209.26 47.40 223.83 44.65 C 231.57 43.19 238.62 42.87 247.13 42.21 A 8.48 8.30 -41.4 0 1 249.25 42.32 L 254.23 43.24 A 0.88 0.88 0.0 0 1 254.28 44.96 C 249.56 46.17 243.45 46.29 238.61 47.18 Q 222.67 50.08 206.67 55.94 C 191.43 61.52 179.57 73.25 173.70 88.48 Q 172.70 91.07 170.27 102.66 Q 166.93 118.50 158.95 133.71 Q 148.73 153.16 134.24 173.51 C 124.50 187.20 111.40 199.87 100.02 210.03 C 91.09 218.00 80.96 226.69 71.01 235.82 Q 65.88 240.51 60.60 245.00 Z";

type Variant = "default" | "inverse";

const TINTS: Record<Variant, { tile: string; bird: string; word: string }> = {
  default: {
    tile: colors.foreground,
    bird: colors.canvas,
    word: colors.foreground,
  },
  // Marca negativa, sobre fondo oscuro.
  inverse: { tile: dark.foreground, bird: dark.canvas, word: dark.foreground },
};

/**
 * Ícono de Nayra: colibrí sobre un cuadrado de esquinas al 20% y el punto
 * ámbar. Decorativo: el nombre accesible lo pone quien lo envuelve.
 */
export const NayraIcon = memo(function NayraIcon({
  size,
  variant = "default",
}: {
  size: number;
  variant?: Variant;
}) {
  const tint = TINTS[variant];
  return (
    // `aria-hidden` y no las props legadas: react-native-web ya no las
    // reconoce y acaban como atributos sueltos en el DOM.
    <View aria-hidden>
      <Svg width={size} height={size} viewBox="0 0 340 340">
        <Rect width={340} height={340} rx={68} fill={tint.tile} />
        <G transform="translate(40,52)">
          <Path d={COLIBRI_PATH} fill={tint.bird} />
        </G>
        <Circle cx={286} cy={58} r={16} fill={colors.amber} />
      </Svg>
    </View>
  );
});

type LogoProps = {
  /** Lado del ícono; la palabra se escala con él. */
  size?: number;
  /** `row`: ícono y palabra en línea (barras). `stack`: palabra debajo. */
  layout?: "row" | "stack";
  variant?: Variant;
  style?: StyleProp<ViewStyle>;
};

/**
 * Logo de Nayra: ícono + «nayra» en Geist 600. La palabra es texto y no una
 * imagen, igual que en la web.
 */
export const Logo = memo(function Logo({
  size = 24,
  layout = "row",
  variant = "default",
  style,
}: LogoProps) {
  const stacked = layout === "stack";
  // Proporciones del diseño: 24 → 18 en línea, 72 → 32 apilado.
  const word = Math.round(stacked ? size * 0.44 : size * 0.75);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Nayra"
      style={[
        stacked ? styles.stack : styles.row,
        { gap: stacked ? 16 : Math.round(size / 3) },
        style,
      ]}
    >
      <NayraIcon size={size} variant={variant} />
      <Text
        style={[
          styles.word,
          {
            fontSize: word,
            letterSpacing: -0.045 * word,
            color: TINTS[variant].word,
          },
        ]}
      >
        nayra
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  stack: { alignItems: "flex-start" },
  word: { fontFamily: fonts.wordmark, includeFontPadding: false },
});
