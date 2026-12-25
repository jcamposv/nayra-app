import { memo, useCallback } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Image } from "expo-image";
import { useTranslation } from "react-i18next";

import { ZoomablePhoto } from "@/components/gallery/zoomable-photo";
import type { PreviewState } from "@/lib/use-photo-previews";
import { dark, fonts, fontSize, radius, spacing } from "@/lib/theme";

type Props = {
  id: string;
  width: number;
  height: number;
  /** Miniatura de la grilla: se ve mientras llega la vista previa. */
  thumbUrl: string | null;
  /** Ancho entre alto de la foto, si se conoce. */
  ratio: number | null;
  /** Nombre para el lector de pantalla: «Foto 3 de 120, Foto DSC_4521». */
  label: string;
  /** Sin valor: la vista previa se está pidiendo. */
  preview: PreviewState | undefined;
  zoomed: boolean;
  onZoomChange: (id: string, zoomed: boolean) => void;
  onRetry: (id: string) => void;
  onImageError: (id: string) => void;
  onImageLoad: (id: string) => void;
};

/**
 * Una foto del visor. Memoizada y con callbacks que reciben el id: al llegar
 * una vista previa solo se repinta su página.
 */
export const ViewerPage = memo(function ViewerPage({
  id,
  width,
  height,
  thumbUrl,
  ratio,
  label,
  preview,
  zoomed,
  onZoomChange,
  onRetry,
  onImageError,
  onImageLoad,
}: Props) {
  const { t } = useTranslation();
  const zoom = useCallback(
    (next: boolean) => onZoomChange(id, next),
    [onZoomChange, id],
  );
  const retry = useCallback(() => onRetry(id), [onRetry, id]);
  const url = preview?.status === "ready" ? preview.url : null;
  // Sin URL no hay vista previa que haya fallado: en Android la imagen sin
  // fuente también avisa de error, y no debe gastar la renovación ni mostrar
  // la tarjeta con la petición aún en camino.
  const error = useCallback(() => {
    if (url) onImageError(id);
  }, [onImageError, id, url]);
  // Solo cuenta la vista previa: mientras no hay URL lo que carga es la miniatura.
  const load = useCallback(() => {
    if (url) onImageLoad(id);
  }, [onImageLoad, id, url]);

  return (
    // Recorta: con zoom la foto no se sale sobre las vecinas.
    <View style={[styles.page, { width, height }]}>
      <ZoomablePhoto
        width={width}
        height={height}
        ratio={ratio}
        zoomed={zoomed}
        onZoomChange={zoom}
      >
        <Image
          // Una vista nueva por foto. Al reciclar la celda, expo-image en iOS
          // no cancela la descarga anterior si la fuente nueva es `null`: la
          // foto de antes terminaba de bajar y se pintaba aquí, con el
          // contador de esta.
          key={id}
          source={url ? { uri: url, cacheKey: `${id}-preview` } : null}
          // La misma entrada de caché que la grilla: no se baja otra vez.
          placeholder={thumbUrl ? { uri: thumbUrl, cacheKey: id } : null}
          placeholderContentFit="contain"
          // En memoria y no en disco: el preview de 1600px es el artefacto
          // más valioso que toca el dispositivo, y son pocas a la vez.
          cachePolicy="memory"
          recyclingKey={id}
          contentFit="contain"
          transition={160}
          onError={error}
          onLoad={load}
          accessible
          accessibilityRole="image"
          accessibilityLabel={label}
          style={styles.photo}
        />
      </ZoomablePhoto>
      {preview === undefined ? (
        <ActivityIndicator
          style={styles.spinner}
          color={dark.foreground}
          pointerEvents="none"
        />
      ) : preview.status === "error" ? (
        <View style={styles.failed} pointerEvents="box-none">
          <View style={styles.failedCard} accessibilityLiveRegion="polite">
            <Text style={styles.failedText}>{t("gallery.photoFailed")}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={retry}
              style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
            >
              <Text style={styles.retryText}>{t("gallery.retry")}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  page: { overflow: "hidden" },
  photo: { flex: 1 },
  spinner: { position: "absolute", top: "50%", alignSelf: "center" },
  failed: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
  },
  failedCard: {
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: dark.border,
    backgroundColor: dark.surface,
  },
  failedText: {
    fontFamily: fonts.sans,
    color: dark.foreground,
    fontSize: fontSize.sm,
    lineHeight: 20,
    textAlign: "center",
  },
  retry: {
    minHeight: 44,
    minWidth: 120,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: dark.border,
  },
  retryText: {
    fontFamily: fonts.sansSemibold,
    color: dark.foreground,
    fontSize: fontSize.sm,
  },
  pressed: { opacity: 0.7 },
});
