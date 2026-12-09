import { memo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Image as ImageIcon } from "lucide-react-native";

import { coverCacheKey } from "@/lib/cover";
import { colors, radius } from "@/lib/theme";

type Props = {
  /** Lo que se devuelve en `onError`: el padre pasa un callback estable. */
  id: string;
  url: string | null | undefined;
  /** Lado del cuadro: tamaño fijo para que la fila no salte al cargar. */
  size: number;
  /** La carga falló (p. ej. firma caducada y nada en caché). */
  onError?: (id: string) => void;
};

/**
 * Miniatura de portada de una fila de galerías. Decorativa: el título ya
 * nombra la galería, así que el lector de pantalla no la anuncia.
 */
export const CoverThumb = memo(function CoverThumb({ id, url, size, onError }: Props) {
  // Se recuerda qué URL falló: si llega una firma nueva, se vuelve a probar.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const box = { width: size, height: size };
  const showImage = url && url !== failedUrl;

  return (
    <View style={[styles.box, box]} aria-hidden>
      {showImage ? (
        <Image
          // La firma rota; la ruta no. Ver `coverCacheKey`.
          source={{ uri: url, cacheKey: coverCacheKey(url) }}
          cachePolicy="memory-disk"
          recyclingKey={coverCacheKey(url)}
          contentFit="cover"
          transition={140}
          onError={() => {
            setFailedUrl(url);
            onError?.(id);
          }}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <ImageIcon size={Math.round(size / 3)} color={colors.muted} strokeWidth={1.25} />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  box: {
    borderRadius: radius.sm,
    overflow: "hidden",
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
});
