import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { FlashList, type ViewToken } from "@shopify/flash-list";
import { router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { ArrowLeft, SearchX } from "lucide-react-native";

import {
  ApiError,
  searchPhotos,
  type ApiErrorCode,
  type PhotoMeta,
} from "@/api/client";
import { Button } from "@/components/button";
import { PhotoTile, tileRatio } from "@/components/photo-tile";
import { favoritesOn } from "@/lib/cover";
import { useGallery } from "@/lib/gallery-context";
import {
  normalizeQuery,
  photosMatching,
  SEARCH_MAX_LENGTH,
} from "@/lib/gallery-sections";
import { useLayout } from "@/lib/layout";
import { useFavoriteToggle } from "@/lib/use-favorite-toggle";
import { colors, fonts, fontSize, radius, spacing } from "@/lib/theme";

const GAP = spacing.sm;
const PREFETCH_MARGIN = 10;
const VIEWABILITY = { itemVisiblePercentThreshold: 1 } as const;

/** Tras un 429 no se vuelve a buscar hasta pasado este rato. */
const TOO_MANY_COOLDOWN_MS = 10_000;

type State =
  /** `blank`: se envió solo espacios; se recuerda qué escribir. */
  | { status: "idle"; blank?: boolean }
  | { status: "loading"; q: string }
  | { status: "error"; q: string; message: string; retryable: boolean }
  | { status: "done"; q: string; matched: string[]; ignored: string[]; photoIds: string[] };

/** Código del backend → texto; `not_found` = la galería ya no tiene buscador. */
function errorState(q: string, code: ApiErrorCode): State {
  if (code === "not_found") {
    return { status: "error", q, message: "search.errors.unavailable", retryable: false };
  }
  const message =
    code === "offline"
      ? "errors.offline"
      : code === "too_many_attempts"
        ? "search.errors.tooMany"
        : "errors.generic";
  return { status: "error", q, message, retryable: true };
}

/**
 * Búsqueda por palabras sobre las etiquetas de la galería (nayra#216). Se
 * busca al confirmar con el teclado, no a cada letra: el endpoint admite 60
 * búsquedas por minuto y dispositivo. Los resultados conservan el orden de la
 * galería y se abren en el mismo visor.
 */
export default function GallerySearchScreen() {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const { columns } = useLayout();
  const { manifest, session, selected, urls, ensureUrls, markStale, expireSession } =
    useGallery();
  const { notice, onToggle } = useFavoriteToggle();
  const [text, setText] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });
  const inflight = useRef<AbortController | null>(null);
  // Tras un 429: hasta cuándo no se busca y si el botón «Reintentar» espera.
  const cooldownUntil = useRef(0);
  const [coolingDown, setCoolingDown] = useState(false);

  useEffect(() => () => inflight.current?.abort(), []);

  useEffect(() => {
    if (!coolingDown) return;
    const timer = setTimeout(
      () => setCoolingDown(false),
      Math.max(0, cooldownUntil.current - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [coolingDown]);

  const token = session?.token ?? null;
  const run = useCallback(
    async (raw: string) => {
      const q = normalizeQuery(raw);
      if (!q) {
        inflight.current?.abort();
        setState({ status: "idle", blank: true });
        return;
      }
      // Durante la espera tras un 429 sigue a la vista su aviso.
      if (!token || Date.now() < cooldownUntil.current) return;
      inflight.current?.abort();
      const controller = new AbortController();
      inflight.current = controller;
      setState({ status: "loading", q });
      try {
        const result = await searchPhotos(token, q, controller.signal);
        if (controller.signal.aborted) return;
        setState({ status: "done", q, ...result.query, photoIds: result.photoIds });
      } catch (cause) {
        if (controller.signal.aborted) return;
        const code = cause instanceof ApiError ? cause.code : "server_error";
        // Igual que la galería: sesión muerta = fuera de esta galería, sin
        // un «Reintentar» que repetiría el mismo 401.
        if (code === "session_invalid") {
          expireSession();
          return;
        }
        if (code === "too_many_attempts") {
          cooldownUntil.current = Date.now() + TOO_MANY_COOLDOWN_MS;
          setCoolingDown(true);
        }
        setState(errorState(q, code));
      }
    },
    [token, expireSession],
  );

  const all = manifest?.photos;
  const photoIds = state.status === "done" ? state.photoIds : null;
  const results = useMemo(
    () => (all && photoIds ? photosMatching(all, photoIds) : []),
    [all, photoIds],
  );

  const columnWidth = (width - GAP * (columns + 1)) / columns;
  const locked = manifest
    ? manifest.gallery.selectionSubmittedAt != null || !favoritesOn(manifest.gallery)
    : true;

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken<PhotoMeta>[] }) => {
      const indexes = viewableItems
        .map((item) => item.index)
        .filter((i): i is number => i !== null);
      if (indexes.length === 0) return;
      const from = Math.max(0, Math.min(...indexes) - PREFETCH_MARGIN);
      const to = Math.min(results.length, Math.max(...indexes) + PREFETCH_MARGIN);
      ensureUrls(results.slice(from, to).map((photo) => photo.id));
    },
    [ensureUrls, results],
  );

  const onOpen = useCallback((id: string) => {
    router.push(`/gallery/${id}`);
  }, []);

  const renderItem = useCallback(
    ({ item }: { item: PhotoMeta }) => (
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
    ),
    [urls, selected, columnWidth, locked, onOpen, onToggle, markStale],
  );

  const keyExtractor = useCallback((item: PhotoMeta) => item.id, []);

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <StatusBar style="dark" />

      <View style={styles.searchBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("search.back")}
          onPress={() => router.back()}
          hitSlop={8}
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
        >
          <ArrowLeft size={24} color={colors.foreground} strokeWidth={1.25} />
        </Pressable>
        <TextInput
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => void run(text)}
          placeholder={t("search.placeholder")}
          placeholderTextColor={colors.muted}
          accessibilityLabel={t("search.label")}
          returnKeyType="search"
          enablesReturnKeyAutomatically
          clearButtonMode="while-editing"
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          maxLength={SEARCH_MAX_LENGTH}
          style={styles.input}
        />
      </View>

      <SearchBody
        state={state}
        count={results.length}
        retryDisabled={coolingDown}
        onRetry={() => state.status === "error" && void run(state.q)}
      />

      {state.status === "done" && results.length > 0 ? (
        <FlashList
          data={results}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          numColumns={columns}
          masonry
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={VIEWABILITY}
          contentContainerStyle={styles.list}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        />
      ) : null}

      {notice ? (
        <View style={styles.notice} accessibilityRole="alert">
          <Text style={styles.noticeText}>{notice}</Text>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

/** Lo que va bajo el buscador: pista, carga, error, vacío o el resumen. */
function SearchBody({
  state,
  count,
  retryDisabled,
  onRetry,
}: {
  state: State;
  count: number;
  retryDisabled: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation();

  if (state.status === "idle") {
    return (
      <Text style={styles.hint} accessibilityLiveRegion="polite">
        {t(state.blank ? "search.blank" : "search.hint")}
      </Text>
    );
  }

  if (state.status === "loading") {
    return (
      <View style={styles.center} accessibilityLabel={t("search.loading")}>
        <ActivityIndicator color={colors.foreground} />
      </View>
    );
  }

  if (state.status === "error") {
    return (
      <View style={styles.center} accessibilityRole="alert">
        <Text style={styles.body}>{t(state.message)}</Text>
        {state.retryable ? (
          <Button
            label={t("gallery.retry")}
            variant="ghost"
            onPress={onRetry}
            disabled={retryDisabled}
            style={styles.retry}
          />
        ) : null}
      </View>
    );
  }

  if (count === 0) {
    // Sin palabras conocidas el servidor ni busca: se explica qué entiende.
    const unknown = state.matched.length === 0;
    return (
      <View style={styles.center} accessibilityLiveRegion="polite">
        <SearchX size={24} color={colors.foreground} strokeWidth={1.25} />
        <Text style={styles.emptyTitle}>{t("search.empty", { q: state.q })}</Text>
        <Text style={styles.body}>
          {t(unknown ? "search.emptyUnknown" : "search.emptyTryFewer")}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.summary} accessibilityLiveRegion="polite">
      <Text style={styles.summaryText}>
        {t("search.matched", { words: state.matched.join(", "), count })}
      </Text>
      {state.ignored.length > 0 ? (
        <Text style={styles.summaryMuted}>
          {t("search.ignored", { words: state.ignored.join(", ") })}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  pressed: { opacity: 0.6 },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    paddingHorizontal: spacing.xs,
    paddingRight: spacing.md,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  input: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    fontFamily: fonts.sans,
    fontSize: fontSize.md,
    color: colors.foreground,
  },
  hint: {
    fontFamily: fonts.sans,
    fontSize: fontSize.sm,
    lineHeight: 22,
    color: colors.muted,
    padding: spacing.md,
  },
  center: {
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    gap: spacing.sm,
  },
  emptyTitle: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.md,
    color: colors.foreground,
    textAlign: "center",
  },
  body: {
    fontFamily: fonts.sans,
    fontSize: fontSize.sm,
    lineHeight: 22,
    color: colors.muted,
    textAlign: "center",
  },
  retry: { alignSelf: "stretch", marginTop: spacing.sm },
  summary: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    gap: spacing.xs,
  },
  summaryText: {
    fontFamily: fonts.sansMedium,
    fontSize: fontSize.sm,
    color: colors.foreground,
  },
  summaryMuted: {
    fontFamily: fonts.sans,
    fontSize: fontSize.xs,
    color: colors.muted,
  },
  list: {
    paddingHorizontal: GAP / 2,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
  },
  notice: {
    position: "absolute",
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.xl * 2,
    backgroundColor: colors.foreground,
    borderRadius: radius.sm,
    padding: spacing.md,
  },
  noticeText: {
    fontFamily: fonts.sans,
    color: colors.onPrimary,
    fontSize: fontSize.sm,
    lineHeight: 20,
  },
});
