import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { FlashList, type ViewToken } from "@shopify/flash-list";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Heart, X } from "lucide-react-native";

import { fetchPreview, type PhotoMeta } from "@/api/client";
import { favoritesOn } from "@/lib/cover";
import { useGallery } from "@/lib/gallery-context";
import { ProtectedLine } from "@/components/protected-line";
import { colors, dark, fonts, fontSize, radius, spacing } from "@/lib/theme";
import { PhotoCodeLabel } from "@/components/photo-code-label";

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
  const { manifest, session, selected, toggle } = useGallery();

  const photos = manifest?.photos ?? [];
  const initialIndex = Math.max(
    0,
    photos.findIndex((photo) => photo.id === photoId),
  );
  const [index, setIndex] = useState(initialIndex);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );
  // Ids ya pedidos. Sin esto, cada preview que llega vuelve a disparar el
  // efecto y las vecinas se piden dos y tres veces antes de resolver.
  const requested = useRef<Set<string>>(new Set());

  // Se piden los previews de la foto visible y sus vecinas: el volumen es
  // bajo, así que no hace falta ni lote ni ventana como en la grilla.
  useEffect(() => {
    const token = session?.token;
    if (!token) return;
    const wanted = [photos[index - 1], photos[index], photos[index + 1]].filter(
      (photo): photo is PhotoMeta => Boolean(photo),
    );
    let active = true;
    for (const photo of wanted) {
      if (requested.current.has(photo.id)) continue;
      requested.current.add(photo.id);
      fetchPreview(token, photo.id)
        .then((result) => {
          if (active) {
            setPreviews((prev) => ({ ...prev, [photo.id]: result.url }));
          }
        })
        .catch(() => {
          // Se libera para reintentar al volver a pasar por esta foto.
          requested.current.delete(photo.id);
        });
    }
    return () => {
      active = false;
    };
  }, [index, photos, session?.token]);

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken<PhotoMeta>[] }) => {
      const first = viewableItems[0]?.index;
      if (typeof first === "number") setIndex(first);
    },
    [],
  );

  const renderItem = useCallback(
    ({ item }: { item: PhotoMeta }) => (
      <View style={{ width, height: stageHeight }}>
        <Image
          source={
            previews[item.id]
              ? { uri: previews[item.id], cacheKey: `${item.id}-preview` }
              : null
          }
          // En memoria y no en disco: el preview de 1600px es el artefacto
          // más valioso que toca el dispositivo, y son pocas a la vez.
          cachePolicy="memory"
          recyclingKey={item.id}
          contentFit="contain"
          transition={160}
          style={styles.photo}
        />
        {!previews[item.id] ? (
          <ActivityIndicator style={styles.spinner} color={dark.foreground} />
        ) : null}
      </View>
    ),
    [previews, width, stageHeight],
  );

  const keyExtractor = useCallback((item: PhotoMeta) => item.id, []);

  const onToggle = useCallback(
    async (id: string) => {
      const result = await toggle(id);
      const message =
        result === "limit_reached"
          ? t("gallery.limitReached", {
              count: manifest?.gallery.selectionLimit ?? 0,
              limit: manifest?.gallery.selectionLimit ?? 0,
            })
          : result === "already_submitted"
            ? t("gallery.alreadySubmitted")
            : null;
      if (!message) return;
      setNotice(message);
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
      noticeTimer.current = setTimeout(() => setNotice(null), 2600);
    },
    [toggle, t, manifest?.gallery.selectionLimit],
  );

  const current = photos[index];
  const isSelected = current ? selected.has(current.id) : false;
  // Selección enviada o galería de solo entrega: sin corazón.
  const locked =
    manifest?.gallery.selectionSubmittedAt != null ||
    (manifest ? !favoritesOn(manifest.gallery) : false);

  return (
    <View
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
        <Text style={styles.counter}>
          {t("gallery.counter", { current: index + 1, total: photos.length })}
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
            data={photos}
            renderItem={renderItem}
            keyExtractor={keyExtractor}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            initialScrollIndex={initialIndex}
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={VIEWABILITY}
          />
        ) : null}

        {/* Fuera del bloque del corazón: si la selección quedó sellada el
            corazón desaparece, pero el aviso tiene que seguir viéndose. */}
        {notice ? (
          <View style={styles.notice} accessibilityRole="alert" pointerEvents="none">
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.bottom}>
        {current && !locked ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(
              isSelected ? "gallery.unselect" : "gallery.select",
            )}
            accessibilityState={{ selected: isSelected }}
            onPress={() => void onToggle(current.id)}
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
        ) : null}
        <ProtectedLine text={t("protection.notice")} tone="dark" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: dark.canvas },
  photo: { flex: 1 },
  spinner: { position: "absolute", top: "50%", alignSelf: "center" },
  pressed: { opacity: 0.7 },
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
  heartButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    height: 52,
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
  },
  notice: {
    position: "absolute",
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.md,
    padding: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: dark.surface,
    borderWidth: 1,
    borderColor: dark.border,
  },
  noticeText: {
    fontFamily: fonts.sans,
    color: dark.foreground,
    fontSize: fontSize.sm,
    lineHeight: 20,
    textAlign: "center",
  },
});
