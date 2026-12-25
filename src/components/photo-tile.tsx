import { memo, useCallback, useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useTranslation } from "react-i18next";
import { Heart } from "lucide-react-native";

import { colors, fonts, radius } from "@/lib/theme";
import { PhotoCodeLabel } from "@/components/photo-code-label";

/** Proporción de reserva cuando el servidor aún no sabe el tamaño real. */
const FALLBACK_RATIO = 3 / 4;

/**
 * Cada tile respeta la proporción real de su foto: eso es lo que hace que la
 * retícula sea masonry y no un mosaico de recortes cuadrados.
 */
export function tileRatio(photo: { w: number | null; h: number | null }): number {
  return photo.w && photo.h ? photo.w / photo.h : FALLBACK_RATIO;
}

type Props = {
  id: string;
  url: string | null;
  /** Código para nombrar la foto; sin él no se pinta la etiqueta. */
  code?: string;
  selected: boolean;
  /** Ancho de columna; el alto sale de la proporción real de la foto. */
  columnWidth: number;
  ratio: number;
  /** Separación entre tiles, aplicada como padding del propio ítem. */
  gap: number;
  /** Con la selección enviada ya no se puede cambiar: se oculta el corazón. */
  locked: boolean;
  onOpen: (id: string) => void;
  /** Recibe el valor que se quiere dejar, no «alternar». */
  onToggle: (id: string, selected: boolean) => void;
  onError: (id: string) => void;
};

/**
 * Ítem de la grilla. Memoizado y con callbacks que reciben el id en vez de
 * cerrar sobre él desde el padre: así una galería de 300 fotos no
 * re-renderiza entera cada vez que cambia una favorita.
 */
export const PhotoTile = memo(function PhotoTile({
  id,
  url,
  code,
  selected,
  columnWidth,
  ratio,
  gap,
  locked,
  onOpen,
  onToggle,
  onError,
}: Props) {
  const { t } = useTranslation();

  const open = useCallback(() => onOpen(id), [onOpen, id]);
  const toggle = useCallback(
    () => onToggle(id, !selected),
    [onToggle, id, selected],
  );
  const error = useCallback(() => onError(id), [onError, id]);

  // La geometría vive en el elemento raíz: masonry mide lo que devuelve
  // renderItem, y un alto puesto en un hijo interior no le llega.
  const cell = useMemo(
    () => ({
      width: columnWidth + gap,
      height: Math.round(columnWidth / ratio) + gap,
      padding: gap / 2,
    }),
    [columnWidth, ratio, gap],
  );

  return (
    <View style={cell}>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={
          code
            ? `${t("gallery.openPhoto")}, ${t("gallery.photoCode", { code })}`
            : t("gallery.openPhoto")
        }
        onPress={open}
        // Solo opacidad: no mueve los límites del ítem ni dispara layout.
        style={({ pressed }) => [styles.press, pressed && styles.pressed]}
      >
        <Image
          // `cacheKey` fija la entrada de caché al id de la foto: la URL
          // firmada rota cada dos horas, pero los bytes ya descargados se
          // siguen reusando en vez de bajarse otra vez.
          source={url ? { uri: url, cacheKey: id } : null}
          // La caché de expo-image vive en el sandbox de la app: no es la
          // fototeca, no se ve en Fotos y se borra con la app.
          cachePolicy="memory-disk"
          // Sin esto el reciclado de FlashList enseña la foto anterior un
          // instante al hacer scroll rápido.
          recyclingKey={id}
          contentFit="cover"
          transition={140}
          onError={error}
          style={styles.image}
        />
      </Pressable>

      {/* Solo se muestra: nunca se graba en la imagen ni en las descargas. */}
      {code ? (
        // Oculta para el lector de pantalla: el código ya va en la etiqueta
        // de la miniatura y se anunciaría dos veces.
        <View
          style={styles.code}
          pointerEvents="none"
          aria-hidden
        >
          {/* El código es el nombre de cámara (DSC_4521, a veces largo):
              una línea, cortada por delante; el " · 2" nunca se corta. */}
          <PhotoCodeLabel
            code={code}
            width={columnWidth * 0.8 - 12}
            fontSize={12}
            letterSpacing={0.7}
            style={styles.codeText}
          />
        </View>
      ) : null}

      {locked ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(selected ? "gallery.unselect" : "gallery.select")}
          accessibilityState={{ selected }}
          onPress={toggle}
          style={({ pressed }) => [styles.heart, pressed && styles.pressed]}
        >
          {/* Marcada: disco blanco con el corazón en vino. Sin marcar:
              velo oscuro con el contorno en blanco, legible sobre cualquier
              foto. */}
          <View style={[styles.heartDisc, selected && styles.heartDiscSelected]}>
            <Heart
              size={20}
              strokeWidth={selected ? 1.25 : 1.5}
              color={selected ? colors.wine : colors.onPrimary}
              fill={selected ? colors.wine : "transparent"}
            />
          </View>
        </Pressable>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  press: { flex: 1, overflow: "hidden" },
  pressed: { opacity: 0.8 },
  image: { flex: 1, backgroundColor: colors.surface },
  // 44 de área táctil con un disco visible de 36.
  heart: {
    position: "absolute",
    right: 4,
    bottom: 4,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  heartDisc: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
    backgroundColor: colors.scrim,
  },
  heartDiscSelected: { backgroundColor: colors.canvas },
  // Esquina opuesta al corazón y pequeña: identifica sin tapar la foto.
  code: {
    position: "absolute",
    left: 8,
    top: 8,
    // No pasa del ancho de la miniatura, por largo que sea el nombre.
    maxWidth: "80%",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
    backgroundColor: "rgba(15, 15, 15, 0.6)",
  },
  codeText: {
    fontFamily: fonts.sansSemibold,
    fontSize: 12,
    color: colors.onPrimary,
    fontVariant: ["tabular-nums"],
    letterSpacing: 0.7,
  },
});
