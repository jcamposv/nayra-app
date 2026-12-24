import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, RefreshControl, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { FlashList } from "@shopify/flash-list";
import { useTranslation } from "react-i18next";

import { listGalleries, type StudioGallery } from "@/api/studio";
import { Button } from "@/components/button";
import { TodayListHeader } from "@/components/studio/today-list-header";
import { GalleryRow } from "@/components/studio/gallery-row";
import { LoadingState, MessageState, Notice, ScreenHeader } from "@/components/studio/ui";
import {
  dismissPushInvite,
  enablePush,
  getPushStatus,
  pushInviteSeen,
} from "@/lib/studio/push";
import { isListStale, mergeCoverUrls } from "@/lib/cover";
import { useStudio } from "@/lib/studio/studio-context";
import { useErrorText, useRetryOnRecovery } from "@/lib/studio/use-resource";
import { useToday } from "@/lib/studio/use-today";
import { colors, fonts, fontSize, spacing } from "@/lib/theme";

const PAGE = 50;

/** Tope del endpoint: re-firmar portadas recorre la lista en pocos viajes. */
const COVER_PAGE = 200;

/**
 * Invitación a activar avisos. El permiso del sistema se pide aquí, después
 * de que el fotógrafo ve su lista y entiende para qué sirve, y no al abrir la
 * app: un «no» del sistema ya no se puede volver a preguntar.
 */
function PushInvite() {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  // Lo que salió mal al activar: se dice en la misma tarjeta, no en silencio.
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [status, seen] = await Promise.all([getPushStatus(), pushInviteSeen()]);
      if (!active) return;
      if (status === "token_in_use") {
        setProblem(t("studio.push.tokenInUse"));
        setVisible(true);
      } else if (status === "email_unverified") {
        setProblem(t("studio.push.emailUnverified"));
        setVisible(true);
      } else if (status === "failed") {
        setProblem(t("studio.push.failedHint"));
        setVisible(true);
      } else {
        setVisible(status === "undetermined" && !seen);
      }
    })().catch((cause) => console.warn("No se pudo leer el permiso de avisos", cause));
    return () => {
      active = false;
    };
  }, [t]);

  if (!visible) return null;

  if (problem) {
    return (
      <View style={styles.invite}>
        <Notice text={problem} />
        <Button label={t("studio.common.close")} variant="ghost" onPress={() => setVisible(false)} />
      </View>
    );
  }

  return (
    <View style={styles.invite}>
      <Text style={styles.inviteTitle}>{t("studio.push.inviteTitle")}</Text>
      <Text style={styles.inviteBody}>{t("studio.push.inviteBody")}</Text>
      <View style={styles.inviteActions}>
        <Button
          label={t("studio.push.enable")}
          loading={pending}
          onPress={() => {
            setPending(true);
            enablePush()
              .then((status) => {
                if (status === "token_in_use") setProblem(t("studio.push.tokenInUse"));
                else if (status === "email_unverified") setProblem(t("studio.push.emailUnverified"));
                else if (status === "failed") setProblem(t("studio.push.failedHint"));
                else if (status === "unavailable") setProblem(t("studio.push.unavailable"));
                else setVisible(false);
              })
              .catch((cause) => {
                console.error("No se pudieron activar los avisos", cause);
                setProblem(t("studio.push.failedHint"));
              })
              .finally(() => setPending(false));
          }}
          style={styles.flex}
        />
        <Button
          label={t("studio.push.later")}
          variant="ghost"
          onPress={() => {
            setVisible(false);
            void dismissPushInvite();
          }}
          style={styles.flex}
        />
      </View>
    </View>
  );
}

/** Galerías con su actividad, de 50 en 50 por cursor. */
export default function StudioGalleriesScreen() {
  const { t } = useTranslation();
  const { me } = useStudio();
  const errorText = useErrorText();
  const today = useToday();
  const [items, setItems] = useState<StudioGallery[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [moreError, setMoreError] = useState<unknown>(null);
  const seq = useRef(0);
  // Cuándo llegó la primera página: las portadas vienen firmadas por ~2 h.
  const loadedAt = useRef<number | null>(null);

  const applyFirst = useCallback((id: number, page: Awaited<ReturnType<typeof listGalleries>>) => {
    if (id !== seq.current) return;
    loadedAt.current = Date.now();
    setItems(page.galleries);
    setCursor(page.nextCursor);
    setDone(page.nextCursor === null);
    setError(null);
    setMoreError(null);
  }, []);

  const fetchFirst = useCallback(() => {
    const id = ++seq.current;
    return listGalleries(null, PAGE)
      .then((page) => applyFirst(id, page))
      .catch((cause) => {
        if (id === seq.current) setError(cause);
      })
      .finally(() => {
        if (id === seq.current) {
          setLoading(false);
          setRefreshing(false);
        }
      });
  }, [applyFirst]);

  const loadFirst = useCallback(
    (mode: "load" | "refresh") => {
      if (mode === "load") setLoading(true);
      else setRefreshing(true);
      return fetchFirst();
    },
    [fetchFirst],
  );

  const loadMore = useCallback(async () => {
    if (done || loadingMore || !cursor || loading || refreshing) return;
    const id = seq.current;
    setLoadingMore(true);
    try {
      const page = await listGalleries(cursor, PAGE);
      if (id !== seq.current) return;
      setItems((prev) => {
        const seen = new Set(prev.map((g) => g.id));
        return [...prev, ...page.galleries.filter((g) => !seen.has(g.id))];
      });
      setCursor(page.nextCursor);
      setDone(page.nextCursor === null);
      setMoreError(null);
    } catch (cause) {
      if (id === seq.current) setMoreError(cause);
    } finally {
      setLoadingMore(false);
    }
  }, [cursor, done, loading, loadingMore, refreshing]);

  useEffect(() => {
    void fetchFirst();
  }, [fetchFirst]);

  useRetryOnRecovery(error, fetchFirst, moreError, loadMore);

  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  const renewing = useRef(false);

  /**
   * Re-firma las portadas de lo ya cargado sin tocar la paginación: recorre
   * la lista hasta cubrir las filas que hay (de 200 en 200) y solo cambia
   * `coverUrl`. No se pierden páginas ni el scroll. Si mientras tanto se tiró
   * para refrescar, ese resultado manda y esto se descarta.
   */
  const renewCovers = useCallback(async () => {
    if (renewing.current) return;
    renewing.current = true;
    const id = seq.current;
    const startedAt = Date.now();
    try {
      const pending = new Set(itemsRef.current.map((g) => g.id));
      const maxPages = Math.ceil(pending.size / COVER_PAGE) + 1;
      const fresh: StudioGallery[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < maxPages && pending.size > 0; page++) {
        const result = await listGalleries(cursor, COVER_PAGE);
        if (id !== seq.current) return;
        for (const gallery of result.galleries) {
          fresh.push(gallery);
          pending.delete(gallery.id);
        }
        cursor = result.nextCursor;
        if (cursor === null) break;
      }
      setItems((prev) => mergeCoverUrls(prev, fresh));
      loadedAt.current = startedAt;
    } catch (cause) {
      // Sin red: siguen las portadas en caché; se reintenta en el próximo foco.
      console.warn("No se pudieron renovar las portadas", cause);
    } finally {
      renewing.current = false;
    }
  }, []);

  // Al volver a la pestaña con las firmas de las portadas ya caducadas, se
  // re-firman. Los bytes ya bajados salen de la caché.
  useFocusEffect(
    useCallback(() => {
      if (loadedAt.current !== null && isListStale(loadedAt.current)) void renewCovers();
    }, [renewCovers]),
  );

  const open = useCallback((id: string) => router.push(`/studio/gallery/${id}`), []);

  const [atTop, setAtTop] = useState(true);
  const previousAtTop = useRef(true);
  const updateScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = event.nativeEvent.contentOffset.y <= 4;
    if (next === previousAtTop.current) return;
    previousAtTop.current = next;
    setAtTop(next);
  }, []);
  const header = useMemo(() => (
    <View>
      <ScreenHeader title={t("studio.galleries.title")} subtitle={me?.studio.name} />
      {me ? (
        <TodayListHeader
          key={today.key}
          active={today.active}
          day={today.day}
          atTop={atTop}
          state={today.state}
          timeZone={me.studio.timezone}
          loading={today.loading}
          onRetry={today.refresh}
        />
      ) : null}
      <PushInvite />
      <View style={styles.rule} />
    </View>
  ), [atTop, me, t, today.active, today.day, today.key, today.state, today.loading, today.refresh]);

  return (
    <View style={styles.root}>
      <FlashList
        data={items}
        onScroll={updateScroll}
        scrollEventThrottle={16}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <GalleryRow gallery={item} onOpen={open} />}
        ListHeaderComponent={
          <View>
            {header}
            {error && items.length > 0 ? <Notice tone="error" text={errorText(error)} /> : null}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <LoadingState />
          ) : error ? (
            <MessageState
              title={t("studio.errors.loadTitle")}
              body={errorText(error)}
              actionLabel={t("studio.common.retry")}
              onAction={() => void loadFirst("load")}
            />
          ) : (
            <MessageState title={t("studio.galleries.emptyTitle")} body={t("studio.galleries.empty")} />
          )
        }
        ListFooterComponent={
          loadingMore ? (
            <ActivityIndicator style={styles.footer} color={colors.foreground} />
          ) : moreError ? (
            <View style={styles.footer}>
              <Notice tone="error" text={errorText(moreError)} />
              <Button
                label={t("studio.common.retry")}
                variant="ghost"
                onPress={() => void loadMore()}
                style={styles.retry}
              />
            </View>
          ) : null
        }
        onEndReached={() => void loadMore()}
        onEndReachedThreshold={0.5}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              void loadFirst("refresh");
              void today.refresh();
            }}
            tintColor={colors.foreground}
          />
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  rule: { height: 1, backgroundColor: colors.foreground, marginHorizontal: spacing.lg },
  footer: { padding: spacing.lg, gap: spacing.sm },
  retry: { alignSelf: "stretch" },
  invite: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.surface,
  },
  inviteTitle: { fontFamily: fonts.sansSemibold, fontSize: fontSize.md, color: colors.foreground },
  inviteBody: { fontFamily: fonts.sans, fontSize: fontSize.sm, lineHeight: 22, color: colors.muted },
  inviteActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs },
});
