import { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { FlashList, type FlashListRef, type ViewToken } from "@shopify/flash-list";
import { router, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Heart, X } from "lucide-react-native";

import type { PhotoMeta } from "@/api/client";
import { FavoriteNotice } from "@/components/gallery/favorite-notice";
import { ViewerPage } from "@/components/gallery/viewer-page";
import { PhotoCodeLabel } from "@/components/photo-code-label";
import { ProtectedLine } from "@/components/protected-line";
import { selectionLocked } from "@/lib/cover";
import { useGallery } from "@/lib/gallery-context";
import { colors, dark, fonts, fontSize, radius, spacing } from "@/lib/theme";
import { useFavoriteToggle } from "@/lib/use-favorite-toggle";
import { usePhotoPreviews } from "@/lib/use-photo-previews";

const VIEWABILITY = { itemVisiblePercentThreshold: 60 } as const;

export default function PhotoViewerScreen() {
  const { t } = useTranslation();
  const { photoId } = useLocalSearchParams<{ photoId: string }>();
  const { width } = useWindowDimensions();
  // Cada lado de la barra (cerrar | contador | código) se lleva lo que deja
  // el contador ("12 de 340", ~96 px).
  const sideWidth = (width - 96) / 2;
  // Alto del área de la foto, entre la barra de arriba y los controles.
  const [stageHeight, setStageHeight] = useState(0);
  const insets = useSafeAreaInsets();
  const { manifest, session, selected, urls, ensureUrls, expireSession } =
    useGallery();
  const { notice, onRetry, onToggle } = useFavoriteToggle();

  const photos = manifest?.photos ?? [];
  const initialIndex = Math.max(
    0,
    photos.findIndex((photo) => photo.id === photoId),
  );
  const [index, setIndex] = useState(initialIndex);
  const indexRef = useRef(initialIndex);
  /**
   * Foto a la que van los botones. Avanza con cada toque, sin esperar a que
   * la lista llegue: dos toques seguidos en «Siguiente» pasan dos fotos.
   */
  const targetRef = useRef<number | null>(null);
  // Foto con zoom, si la hay.
  const [zoomedId, setZoomedId] = useState<string | null>(null);
  const listRef = useRef<FlashListRef<PhotoMeta>>(null);

  // La foto visible y sus vecinas: el volumen es bajo, así que no hace falta
  // ni lote ni ventana como en la grilla.
  const wantedKey = [photos[index - 1], photos[index], photos[index + 1]]
    .flatMap((photo) => photo?.id ?? [])
    .join(",");
  const { previews, retry, fail, loaded } = usePhotoPreviews(
    session?.token,
    wantedKey,
    expireSession,
  );
  // Su miniatura puede no estar pedida (se entró desde la búsqueda) o tener
  // la firma caducada.
  useEffect(() => {
    if (wantedKey) ensureUrls(wantedKey.split(","));
  }, [wantedKey, ensureUrls]);

  const total = photos.length;
  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken<PhotoMeta>[] }) => {
      const first = viewableItems[0]?.index;
      if (typeof first !== "number" || first === indexRef.current) return;
      indexRef.current = first;
      if (targetRef.current === first) targetRef.current = null;
      setIndex(first);
      // Otra foto: el zoom vuelve a cero y la lista se puede deslizar.
      setZoomedId(null);
      AccessibilityInfo.announceForAccessibility(
        t("gallery.counterLabel", { current: first + 1, total }),
      );
    },
    [t, total],
  );

  const onZoomChange = useCallback((id: string, zoomed: boolean) => {
    setZoomedId((prev) => (zoomed ? id : prev === id ? null : prev));
  }, []);

  const goBy = useCallback(
    (step: number) => {
      const from = targetRef.current ?? indexRef.current;
      const next = Math.min(total - 1, Math.max(0, from + step));
      if (next === from) return;
      targetRef.current = next;
      void listRef.current?.scrollToIndex({ index: next, animated: true });
    },
    [total],
  );
  const goPrev = useCallback(() => goBy(-1), [goBy]);
  const goNext = useCallback(() => goBy(1), [goBy]);
  // El cliente arrastró: los botones vuelven a partir de lo que se ve.
  const onScrollBeginDrag = useCallback(() => {
    targetRef.current = null;
  }, []);

  const renderItem = useCallback(
    ({ item, index: position }: { item: PhotoMeta; index: number }) => (
      <ViewerPage
        id={item.id}
        width={width}
        height={stageHeight}
        thumbUrl={urls[item.id]?.url ?? null}
        ratio={item.w && item.h ? item.w / item.h : null}
        label={[
          t("gallery.counterLabel", { current: position + 1, total }),
          item.code ? t("gallery.photoCode", { code: item.code }) : null,
        ]
          .filter(Boolean)
          .join(", ")}
        preview={previews[item.id]}
        zoomed={zoomedId === item.id}
        onZoomChange={onZoomChange}
        onRetry={retry}
        onImageError={fail}
        onImageLoad={loaded}
      />
    ),
    [previews, urls, width, stageHeight, zoomedId, onZoomChange, retry, fail, loaded, t, total],
  );

  const keyExtractor = useCallback((item: PhotoMeta) => item.id, []);

  const current = photos[index];
  const isSelected = current ? selected.has(current.id) : false;
  const locked = manifest ? selectionLocked(manifest.gallery) : false;

  // Quien no ve la tarjeta de error tiene que enterarse de que la foto que
  // tiene delante no cargó.
  const currentFailed = current ? previews[current.id]?.status === "error" : false;
  useEffect(() => {
    // En Android lo lee la región viva de la tarjeta; anunciarlo también lo
    // repetiría.
    if (currentFailed && Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(t("gallery.photoFailed"));
    }
  }, [currentFailed, t]);

  return (
    <GestureHandlerRootView
      style={[
        styles.root,
        { paddingTop: insets.top, paddingBottom: insets.bottom + spacing.sm },
      ]}
    >
      <StatusBar style="light" />

      <View style={styles.top}>
        <View style={styles.side}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("gallery.close")}
            onPress={() => router.back()}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
          >
            <X size={24} color={dark.foreground} strokeWidth={1.25} />
          </Pressable>
        </View>
        <Text
          style={styles.counter}
          accessibilityLabel={t("gallery.counterLabel", {
            current: index + 1,
            total,
          })}
        >
          {t("gallery.counter", { current: index + 1, total })}
        </Text>
        <View style={[styles.side, styles.sideEnd]}>
          {current?.code ? (
            <View
              style={styles.codeBox}
              accessible
              accessibilityLabel={t("gallery.photoCode", { code: current.code })}
            >
              {/* Cortado por delante; el " · 2" nunca se corta. */}
              <PhotoCodeLabel
                code={current.code}
                width={sideWidth - spacing.md}
                fontSize={fontSize.xs}
                letterSpacing={0.8}
                style={styles.code}
              />
            </View>
          ) : null}
        </View>
      </View>

      {/* La foto ocupa todo el hueco entre la barra y los controles; nada
          flota encima de ella. */}
      <View
        style={styles.stage}
        onLayout={(event) => setStageHeight(event.nativeEvent.layout.height)}
      >
        {stageHeight > 0 ? (
          <FlashList
            ref={listRef}
            data={photos}
            renderItem={renderItem}
            keyExtractor={keyExtractor}
            horizontal
            pagingEnabled
            // Con zoom, el dedo mueve la foto; para pasar están los botones.
            scrollEnabled={zoomedId === null}
            onScrollBeginDrag={onScrollBeginDrag}
            showsHorizontalScrollIndicator={false}
            initialScrollIndex={initialIndex}
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={VIEWABILITY}
          />
        ) : null}

        {/* Fuera del bloque del corazón: si la selección quedó sellada el
            corazón desaparece, pero el aviso tiene que seguir viéndose. */}
        {notice ? (
          <FavoriteNotice
            text={notice}
            onRetry={onRetry}
            tone="dark"
            style={styles.notice}
          />
        ) : null}
      </View>

      <View style={styles.bottom}>
        {/* Fuera de la foto y siempre visibles: pasar no depende del gesto. */}
        <View style={styles.controls}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("gallery.prev")}
            accessibilityState={{ disabled: index === 0 }}
            disabled={index === 0}
            onPress={goPrev}
            style={({ pressed }) => [
              styles.navButton,
              pressed && styles.pressed,
              index === 0 && styles.disabled,
            ]}
          >
            <ChevronLeft size={24} color={dark.foreground} strokeWidth={1.25} />
          </Pressable>
          {current && !locked ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t(
                isSelected ? "gallery.unselect" : "gallery.select",
              )}
              accessibilityState={{ selected: isSelected }}
              onPress={() => void onToggle(current.id, !isSelected)}
              style={({ pressed }) => [styles.heartButton, pressed && styles.pressed]}
            >
              <View style={[styles.heartDisc, isSelected && styles.heartDiscSelected]}>
                <Heart
                  size={16}
                  strokeWidth={1.5}
                  color={isSelected ? colors.wine : dark.foreground}
                  fill={isSelected ? colors.wine : "transparent"}
                />
              </View>
              <Text style={styles.heartLabel}>
                {t(isSelected ? "gallery.unselect" : "gallery.select")}
              </Text>
            </Pressable>
          ) : (
            <View style={styles.heartSpace} />
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("gallery.next")}
            accessibilityState={{ disabled: index >= total - 1 }}
            disabled={index >= total - 1}
            onPress={goNext}
            style={({ pressed }) => [
              styles.navButton,
              pressed && styles.pressed,
              index >= total - 1 && styles.disabled,
            ]}
          >
            <ChevronRight size={24} color={dark.foreground} strokeWidth={1.25} />
          </Pressable>
        </View>
        <ProtectedLine text={t("protection.notice")} tone="dark" />
      </View>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: dark.canvas },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.35 },
  top: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.xs,
  },
  // Lados iguales: el contador queda centrado aunque haya código.
  side: { flex: 1, flexDirection: "row" },
  // Margen a la izquierda: el código no queda pegado al contador.
  sideEnd: {
    justifyContent: "flex-end",
    paddingLeft: spacing.sm,
    paddingRight: spacing.md - spacing.xs,
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  counter: {
    fontFamily: fonts.sansSemibold,
    color: dark.foreground,
    fontSize: fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  // Comparte la barra con el contador: un nombre largo se encoge.
  codeBox: { flexShrink: 1, minWidth: 0 },
  code: {
    fontFamily: fonts.sansSemibold,
    color: dark.muted,
    fontSize: fontSize.xs,
    letterSpacing: 0.8,
    fontVariant: ["tabular-nums"],
  },
  stage: { flex: 1, backgroundColor: dark.canvas },
  bottom: {
    gap: 12,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  controls: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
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
  heartSpace: { flex: 1 },
  heartButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    // Con letra grande la etiqueta pasa a dos líneas y el botón crece.
    minHeight: 52,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: dark.border,
    backgroundColor: dark.surface,
  },
  heartDisc: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
  },
  heartDiscSelected: { backgroundColor: colors.canvas },
  heartLabel: {
    fontFamily: fonts.sansSemibold,
    color: dark.foreground,
    fontSize: 16,
    flexShrink: 1,
    textAlign: "center",
  },
  notice: { bottom: spacing.md },
});
