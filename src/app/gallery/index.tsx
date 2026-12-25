import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { FlashList, type FlashListRef, type ViewToken } from "@shopify/flash-list";
import { Image } from "expo-image";
import { router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { Trans, useTranslation } from "react-i18next";
import { ImageOff, Menu, Search } from "lucide-react-native";

import type { PhotoMeta } from "@/api/client";
import { Button } from "@/components/button";
import { GalleryMenu } from "@/components/gallery-menu";
import { SectionBar } from "@/components/gallery/section-bar";
import { SectionHeader } from "@/components/gallery/section-header";
import { PhotoTile, tileRatio } from "@/components/photo-tile";
import { Logo } from "@/components/logo";
import { ProtectedLine } from "@/components/protected-line";
import { favoritesOn, selectionLocked } from "@/lib/cover";
import { useGallery } from "@/lib/gallery-context";
import {
  groupBySection,
  hasSections,
  hasTitledGroup,
  jumpStep,
  type GalleryRow,
} from "@/lib/gallery-sections";
import { FavoriteNotice } from "@/components/gallery/favorite-notice";
import { useFavoriteToggle } from "@/lib/use-favorite-toggle";
import { useLayout } from "@/lib/layout";
import {
  colors,
  fonts,
  fontSize,
  serifTracking,
  spacing,
} from "@/lib/theme";

const GAP = spacing.sm;

/** Cuántas fotos más allá de lo visible se piden por adelantado. */
const PREFETCH_MARGIN = 10;

const VIEWABILITY = { itemVisiblePercentThreshold: 1 } as const;

type Filter = "all" | "favorites";
type Row = GalleryRow<PhotoMeta>;

const NO_GROUPS: { sectionId: string; title: string | null; count: number; index: number }[] = [];

/** Cada cuánto se mira si el salto desde un chip ya paró y dónde quedó. */
const JUMP_POLL_MS = 80;

const getItemType = (row: Row) => row.type;

/** Las cabeceras de momento ocupan todas las columnas. */
const overrideItemLayout = (
  layout: { span?: number },
  row: Row,
  _index: number,
  maxColumns: number,
) => {
  if (row.type === "header") layout.span = maxColumns;
};

export default function GalleryGridScreen() {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const { columns, isTablet } = useLayout();
  const {
    manifest,
    loading,
    error,
    selected,
    urls,
    ensureUrls,
    markStale,
    leave,
    retry,
  } = useGallery();
  const { notice, onRetry, onToggle } = useFavoriteToggle();
  const [chosenFilter, setFilter] = useState<Filter>("all");
  // Sin favoritas no hay pestaña «Favoritas»: al quitar la última se vuelve
  // a «Todas» en vez de quedar en una lista vacía y sin pestañas.
  // Galería de solo entrega: sin corazón, pestañas ni envío de selección.
  const favorites = manifest ? favoritesOn(manifest.gallery) : true;
  const filter: Filter = favorites && selected.size > 0 ? chosenFilter : "all";
  // Y se olvida la elección (ajuste durante el render, sin efecto): al
  // marcar otra favorita no se salta solo a «Favoritas».
  if (selected.size === 0 && chosenFilter !== "all") setFilter("all");
  const [menuOpen, setMenuOpen] = useState(false);

  const columnWidth = (width - GAP * (columns + 1)) / columns;

  const all = useMemo(() => manifest?.photos ?? [], [manifest?.photos]);
  const sections = manifest?.sections;
  // Memos separados: marcar una favorita no rehace las filas por momentos.
  const sectioned = useMemo(
    () => (hasSections(sections) ? groupBySection(all, sections) : null),
    [all, sections],
  );
  const flatRows = useMemo(
    () => all.map((photo): Row => ({ type: "photo", key: photo.id, sectionId: "", photo })),
    [all],
  );
  const favoriteRows = useMemo(
    () => (filter === "favorites" ? flatRows.filter((row) => selected.has(row.key)) : flatRows),
    [flatRows, filter, selected],
  );
  // Por momentos solo en «Todas» y con algún momento con título; «Favoritas»
  // y las galerías sin momentos se ven como siempre.
  const grouped =
    filter === "all" && sectioned !== null && hasTitledGroup(sectioned.groups);
  const rows = grouped ? sectioned.rows : favoriteRows;
  const groups = grouped ? sectioned.groups : NO_GROUPS;

  const listRef = useRef<FlashListRef<Row>>(null);
  const [activeSection, setActiveSection] = useState<string | null>(null);
  /**
   * Salto en curso desde un chip: mientras dura, lo visible no cambia el chip
   * activo. Cada salto lleva su número; el temporizador de un salto viejo no
   * suelta el bloqueo de uno nuevo.
   */
  const jump = useRef<{ id: number; timer?: ReturnType<typeof setTimeout> }>({ id: 0 });
  const jumping = useRef(false);
  useEffect(
    () => () => {
      clearTimeout(jump.current.timer);
      jumping.current = false;
    },
    [],
  );

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken<Row>[] }) => {
      const indexes = viewableItems
        .map((item) => item.index)
        .filter((i): i is number => i !== null);
      if (indexes.length === 0) return;
      const first = Math.min(...indexes);
      const from = Math.max(0, first - PREFETCH_MARGIN);
      const to = Math.min(rows.length, Math.max(...indexes) + PREFETCH_MARGIN);
      const ids: string[] = [];
      for (const row of rows.slice(from, to)) {
        if (row.type === "photo") ids.push(row.photo.id);
      }
      ensureUrls(ids);
      if (grouped && !jumping.current) setActiveSection(rows[first]?.sectionId ?? null);
    },
    [ensureUrls, rows, grouped],
  );

  const releaseJump = useCallback(() => {
    clearTimeout(jump.current.timer);
    jumping.current = false;
  }, []);

  const onSelectSection = useCallback(
    (sectionId: string) => {
      const index = groups.find((group) => group.sectionId === sectionId)?.index;
      const list = listRef.current;
      if (index === undefined || !list) return;
      const id = jump.current.id + 1;
      clearTimeout(jump.current.timer);
      jump.current = { id };
      jumping.current = true;
      setActiveSection(sectionId);

      // Se salta al índice y, con la lista ya parada, se corrige con la
      // posición medida de la cabecera (ver `jumpStep`).
      const startedAt = Date.now();
      let lastOffset = Number.NaN;
      let fixes = 0;
      const settle = () => {
        // Otro salto más nuevo, o el cliente arrastró: este ya no manda.
        if (jump.current.id !== id || !jumping.current) return;
        const layout = list.getLayout(index);
        const at = list.getAbsoluteLastScrollOffset();
        const target = (layout?.y ?? at) + list.getFirstItemOffset();
        const step = layout
          ? jumpStep({
              moved: at !== lastOffset,
              at,
              target,
              fixes,
              elapsedMs: Date.now() - startedAt,
            })
          : "done";
        lastOffset = at;
        if (step === "done") {
          jumping.current = false;
          return;
        }
        if (step === "fix") {
          fixes += 1;
          list.scrollToOffset({ offset: target, animated: true });
        }
        jump.current.timer = setTimeout(settle, JUMP_POLL_MS);
      };
      void list.scrollToIndex({ index, animated: true }).then(settle);
    },
    [groups],
  );

  const onOpen = useCallback((id: string) => {
    router.push(`/gallery/${id}`);
  }, []);

  const submitted = manifest?.gallery.selectionSubmittedAt != null;
  const locked = manifest ? selectionLocked(manifest.gallery) : false;

  const renderItem = useCallback(
    ({ item: row }: { item: Row }) => {
      if (row.type === "header") {
        return <SectionHeader title={row.title} count={row.count} />;
      }
      const item = row.photo;
      return (
        <PhotoTile
          id={item.id}
          url={urls[item.id]?.url ?? null}
          code={item.code}
          selected={selected.has(item.id)}
          columnWidth={columnWidth}
          ratio={tileRatio(item)}
          gap={GAP}
          locked={locked}
          onOpen={onOpen}
          onToggle={onToggle}
          onError={markStale}
        />
      );
    },
    [urls, selected, columnWidth, locked, onOpen, onToggle, markStale],
  );

  const keyExtractor = useCallback((row: Row) => row.key, []);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.foreground} />
      </View>
    );
  }

  if (error || !manifest) {
    return (
      <SafeAreaView style={styles.center}>
        <ImageOff size={24} color={colors.foreground} strokeWidth={1.25} />
        <Text style={styles.errorTitle}>{t("gallery.notFoundTitle")}</Text>
        <Text style={styles.errorBody}>{t(error ?? "gallery.notFound")}</Text>
        {error ? (
          <Button
            label={t("gallery.retry")}
            variant="ghost"
            onPress={retry}
            style={styles.retry}
          />
        ) : null}
        {/* Salida aunque no haya red: la lista vive en el dispositivo. */}
        <Button
          label={t("menu.switch")}
          variant="ghost"
          onPress={() => router.push("/galleries")}
          style={styles.switch}
        />
      </SafeAreaView>
    );
  }

  const { gallery, studio } = manifest;
  const count = selected.size;
  const limit = gallery.selectionLimit;
  // El número va en tinta y con peso: es lo que el cliente busca de un vistazo.
  const counter = (
    <Trans
      i18nKey={limit === null ? "gallery.counterUnlimited" : "gallery.counterIncluded"}
      values={{ count, limit }}
      components={{ b: <Text style={styles.counterStrong} /> }}
    />
  );

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <StatusBar style="dark" />

      <View style={styles.appBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("menu.open")}
          onPress={() => setMenuOpen(true)}
          hitSlop={8}
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
        >
          <Menu size={24} color={colors.foreground} strokeWidth={1.25} />
        </Pressable>

        {/* Con `custom_branding` manda la marca del estudio; sin ella, la de
            Nayra — misma regla que la galería web. */}
        <View style={styles.appBarCenter}>
          {studio.branded && studio.logoUrl ? (
            <Image
              source={{ uri: studio.logoUrl }}
              contentFit="contain"
              accessibilityLabel={studio.name}
              style={styles.studioLogo}
            />
          ) : (
            <Logo size={24} />
          )}
        </View>

        {gallery.searchEnabled ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("search.open")}
            onPress={() => router.push("/gallery/search")}
            hitSlop={8}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
          >
            <Search size={24} color={colors.foreground} strokeWidth={1.25} />
          </Pressable>
        ) : (
          <View style={styles.iconButton} />
        )}
      </View>

      <View style={[styles.titleBlock, isTablet && styles.titleBlockTablet]}>
        <Text style={styles.title} numberOfLines={2} accessibilityRole="header">
          {gallery.title}
        </Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {submitted
            ? t("gallery.submitted")
            : t("gallery.by", { studio: studio.name })}
        </Text>
      </View>

      {/* Pestañas siempre que haya fotos, como en la maqueta. Sin favoritas
          «Favoritas» queda desactivada y se vuelve a «Todas»: quitar la
          última no deja al cliente en una lista vacía. */}
      {favorites && all.length > 0 ? (
        <View style={styles.tabs} accessibilityRole="tablist">
          {(["all", "favorites"] as const).map((key) => {
            const active = filter === key;
            const disabled = key === "favorites" && count === 0;
            return (
              <Pressable
                key={key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active, disabled }}
                disabled={disabled}
                onPress={() => setFilter(key)}
                style={[styles.tab, active && styles.tabActive]}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>
                  {key === "all"
                    ? t("filter.all")
                    : count > 0
                      ? `${t("filter.favorites")} ${count}`
                      : t("filter.favorites")}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <View style={styles.rule} />
      )}

      {grouped ? (
        <SectionBar
          items={groups}
          active={activeSection ?? groups[0]?.sectionId ?? null}
          onSelect={onSelectSection}
        />
      ) : null}

      {/* Marco propio: FlashList 2.0.2 mide el offset de su primer ítem
          contra su contenedor exterior y, colgada directamente de la
          pantalla, le suma todo lo que hay encima (título, pestañas, chips).
          Con ese offset de más, `scrollToIndex` aterrizaba desplazado. */}
      <View style={styles.listFrame}>
        <FlashList
          ref={listRef}
          data={rows}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          getItemType={getItemType}
          overrideItemLayout={overrideItemLayout}
          // Si el cliente arrastra a mitad de un salto, manda lo visible.
          onScrollBeginDrag={releaseJump}
          numColumns={columns}
          masonry
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={VIEWABILITY}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <Text style={styles.empty}>{t("gallery.empty")}</Text>
          }
          ListFooterComponent={
            studio.branded ? null : (
              <View style={styles.madeWith}>
                <Text style={styles.madeWithText}>{t("gallery.madeWith")}</Text>
                <Logo size={16} />
              </View>
            )
          }
        />
      </View>

      {notice ? (
        <FavoriteNotice text={notice} onRetry={onRetry} style={styles.notice} />
      ) : null}

      <View style={styles.bar}>
        {favorites ? (
          <View style={styles.barRow}>
            <Text style={styles.counter} numberOfLines={2} accessibilityLiveRegion="polite">
              {submitted ? t("gallery.submittedHint") : counter}
            </Text>
            <Button
              label={submitted ? t("download.toggle") : t("gallery.submit")}
              onPress={() =>
                router.push(submitted ? "/gallery/download" : "/gallery/submit")
              }
              disabled={!submitted && count === 0}
            />
          </View>
        ) : (
          <Button
            label={t("download.toggle")}
            onPress={() => router.push("/gallery/download")}
          />
        )}
        <ProtectedLine withIcon style={styles.protected} />
      </View>

      <GalleryMenu
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        onDownload={() => {
          setMenuOpen(false);
          router.push("/gallery/download");
        }}
        onSwitch={() => {
          setMenuOpen(false);
          router.push("/galleries");
        }}
        onExit={() => {
          setMenuOpen(false);
          void leave();
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.canvas,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  pressed: { opacity: 0.6 },
  appBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.xs,
  },
  appBarCenter: { flex: 1, alignItems: "center" },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  studioLogo: { width: 104, height: 26 },
  titleBlockTablet: { paddingHorizontal: spacing.xl },
  titleBlock: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  title: {
    fontFamily: fonts.serif,
    fontSize: fontSize.xl,
    lineHeight: 36,
    letterSpacing: serifTracking(fontSize.xl),
    color: colors.foreground,
  },
  subtitle: {
    fontFamily: fonts.sans,
    fontSize: fontSize.sm,
    lineHeight: 22,
    color: colors.muted,
  },
  // Pestañas subrayadas sobre una línea de 1px, como en el diseño.
  tabs: {
    flexDirection: "row",
    gap: spacing.lg,
    paddingHorizontal: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rule: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  // 44 × 44 como mínimo aunque el rótulo sea corto («Todas»).
  tab: {
    height: 44,
    minWidth: 44,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  tabActive: { borderBottomColor: colors.foreground },
  tabText: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    color: colors.muted,
    fontVariant: ["tabular-nums"],
  },
  tabTextActive: { color: colors.foreground },
  listFrame: { flex: 1 },
  // Reserva para la barra fija de abajo: sin esto la última fila queda
  // debajo del contador y del botón.
  list: {
    paddingHorizontal: GAP / 2,
    paddingTop: spacing.md - GAP / 2,
    paddingBottom: spacing.xl * 2,
  },
  empty: {
    fontFamily: fonts.sans,
    color: colors.muted,
    textAlign: "center",
    marginTop: spacing.xl,
    fontSize: fontSize.sm,
  },
  errorTitle: {
    fontFamily: fonts.serif,
    color: colors.foreground,
    fontSize: 28,
    letterSpacing: serifTracking(28),
  },
  errorBody: {
    fontFamily: fonts.sans,
    color: colors.muted,
    fontSize: fontSize.sm,
    textAlign: "center",
    lineHeight: 22,
  },
  retry: { alignSelf: "stretch", marginTop: spacing.sm },
  switch: { alignSelf: "stretch" },
  madeWith: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingVertical: spacing.lg,
  },
  madeWithText: {
    fontFamily: fonts.sans,
    fontSize: fontSize.xs,
    color: colors.muted,
  },
  notice: { bottom: 132 },
  bar: {
    paddingHorizontal: spacing.md,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.canvas,
  },
  barRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  counter: {
    flex: 1,
    fontFamily: fonts.sans,
    color: colors.muted,
    fontSize: fontSize.sm,
    lineHeight: 20,
  },
  counterStrong: {
    fontFamily: fonts.sansSemibold,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  protected: { paddingTop: 12, paddingBottom: spacing.sm },
});
