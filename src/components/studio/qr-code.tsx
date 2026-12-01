import { memo, useMemo } from "react";
import { View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import QRCode from "qrcode";

import { colors } from "@/lib/theme";

/**
 * QR dibujado en SVG a partir de la matriz de `qrcode`: sin imágenes ni red,
 * y nítido a cualquier tamaño. Margen de 4 módulos, el que pide la norma
 * para que lo lean las cámaras.
 */
export const QrCode = memo(function QrCode({
  value,
  size,
  label,
}: {
  value: string;
  size: number;
  label: string;
}) {
  const { path, count } = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: "M" });
    const n = qr.modules.size;
    const data = qr.modules.data;
    let d = "";
    // Una forma por tramo horizontal de módulos oscuros: menos costuras
    // de antialias entre módulos vecinos que un cuadro por módulo.
    for (let y = 0; y < n; y++) {
      let x = 0;
      while (x < n) {
        if (!data[y * n + x]) {
          x++;
          continue;
        }
        const start = x;
        while (x < n && data[y * n + x]) x++;
        d += `M${start + 4} ${y + 4}h${x - start}v1h-${x - start}z`;
      }
    }
    return { path: d, count: n + 8 };
  }, [value]);

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label}>
      <Svg width={size} height={size} viewBox={`0 0 ${count} ${count}`}>
        <Rect width={count} height={count} fill={colors.canvas} />
        <Path d={path} fill={colors.foreground} />
      </Svg>
    </View>
  );
});
