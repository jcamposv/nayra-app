import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ListRenderItem,
  type ViewToken,
} from "react-native";
import { Image } from "expo-image";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { X } from "lucide-react-native";

import {
  ApiError,
  fetchCover,
  redeemDownloadCode,
  refreshDownloads,
  reportPhotoDownload,
  type DownloadItem,
  type Downloads,
} from "@/api/client";
import { Button } from "@/components/button";
import { DownloadPhotoGrid } from "@/components/download-photo-grid";
import { DeliveryTile, SelectableTile } from "@/components/download-photo-tile";
import { ProtectedLine } from "@/components/protected-line";
import {
  downloadPhotoKey,
  indexDownloadPhotos,
  removeUnavailableRetries,
  signedPhotoLink,
  type PhotoLink,
  type SaveOutcome,
} from "@/lib/gallery-download";
import { DOWNLOAD_COLUMNS, downloadTileWidth } from "@/lib/download-photo-layout";
import { useGallery } from "@/lib/gallery-context";
import { useLayout } from "@/lib/layout";
import {
  reportablePhotoId,
  reportPhotoDownloadInBackground,
} from "@/lib/photo-download-report";
import { albumName, splitSavable } from "@/lib/save-to-phone";
import { warnPhotoDelivery } from "@/lib/photo-delivery-log";
import { usePhotoDelivery } from "@/lib/use-photo-delivery";
import {
  colors,
  fonts,
  fontSize,
  radius,
  serifTracking,
  spacing,
} from "@/lib/theme";

const ERRORS: Record<string, string> = {
  invalid_code: "download.errors.invalid",
  code_expired: "download.errors.expired",
  code_exhausted: "download.errors.exhausted",
  code_revoked: "download.errors.revokedError",
  no_photos: "download.errors.noPhotos",
  too_many_attempts: "download.errors.tooManyAttempts",
  offline: "errors.offline",
};

/** Margen para renovar antes de que la URL firmada (15 min) venza en camino. */
const REFRESH_MARGIN_MS = 60_000;

/**
 * Código de favoritas cuya selección el cliente aún no ENVIÓ: no es un error
 * del código sino un paso pendiente, así que lleva su propio aviso y una
 * acción hacia las favoritas en vez de un texto rojo.
 */
function isNeedsSelection(cause: unknown): boolean {
  return cause instanceof ApiError && cause.code === "needs_selection";
}

const THUMB_PREFETCH_MARGIN = 2 * DOWNLOAD_COLUMNS;
const EMPTY_ITEMS: DownloadItem[] = [];

type Links = {
  items: DownloadItem[];
  byPhoto: ReadonlyMap<string, DownloadItem>;
  zipUrl: string | null;
};

const RETIRED_GRANT_ERRORS = new Set([
  "invalid_code", "code_revoked", "code_expired", "code_exhausted", "no_photos",
]);

function outcomeText(
  outcome: SaveOutcome,
  t: TFunction,
): string {
  const lines: string[] = [];
  if (outcome.saved > 0) {
    lines.push(
      outcome.kind === "cancelled"
        ? t("download.save.partial", { count: outcome.saved, total: outcome.total })
        : outcome.album
          ? t("download.save.doneAlbum", {
              count: outcome.saved,
              album: outcome.album,
            })
          : t("download.save.done", { count: outcome.saved }),
    );
  } else if (outcome.kind === "cancelled") {
    lines.push(t("download.save.cancelled"));
  }
  if (outcome.failed.length > 0) {
    lines.push(t("download.save.failed", { count: outcome.failed.length }));
  }
  if (outcome.unavailable > 0) {
    lines.push(t("download.unavailable", { count: outcome.unavailable }));
  }
  return lines.join(" ");
}

export default function DownloadScreen() {
  const { t } = useTranslation();
  const { session, manifest, urls, ensureUrls } = useGallery();
  const { contentWidth, isTablet } = useLayout();
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSelection, setNeedsSelection] = useState(false);
  const [downloadLinks, setDownloadLinks] = useState<Links | null>(null);
  const items = downloadLinks?.items ?? null;
  const zipUrl = downloadLinks?.zipUrl ?? null;
  const [grant, setGrant] = useState<string | null>(null);
  const [cover, setCover] = useState<string | null>(null);
  // «Guardar en el teléfono»: selección, progreso y resultado.
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const list = useRef<FlatList<DownloadItem>>(null);
  const [listContentHeight, setListContentHeight] = useState(0);
  const container = useRef<View>(null);

  // La portada de la propia galería: es contenido, no adorno — le dice al
  // cliente de qué sesión son las fotos que está a punto de descargar.
  useEffect(() => {
    const token = session?.token;
    if (!token || !manifest?.gallery.hasCover) return;
    let active = true;
    fetchCover(token)
      .then((result) => {
        if (active) setCover(result.url);
      })
      .catch(() => {
        // Sin portada la pantalla funciona igual.
      });
    return () => {
      active = false;
    };
  }, [session?.token, manifest?.gallery.hasCover]);

  // Espejo de los enlaces vigentes para el guardado en lote: el bucle corre
  // varios minutos y no puede leer el estado de cuando empezó.
  const linksRef = useRef<{ links: Links | null; expiresAt: number | null; galleryId?: string }>({
    links: null,
    expiresAt: null,
  });

  const token = session?.token;
  const galleryId = session?.galleryId;
  const applyLinks = useCallback((result: Downloads): Links => {
    const expiry = result.expiresAt ? Date.parse(result.expiresAt) : null;
    const links = {
      items: result.items,
      byPhoto: indexDownloadPhotos(result.items),
      zipUrl: result.zipUrl,
    };
    linksRef.current = { links, expiresAt: expiry, galleryId };
    setDownloadLinks(links);
    return links;
  }, [galleryId]);

  const clearLinks = useCallback(() => {
    linksRef.current = { links: null, expiresAt: null };
    setDownloadLinks(null);
    setGrant(null);
    setSelecting(false);
  }, []);

  // Refresco en vuelo: dos toques con enlaces por vencer comparten la misma
  // petición en vez de lanzar refrescos concurrentes.
  const refreshing = useRef<Promise<Downloads> | null>(null);

  /**
   * Las URLs firmadas viven 15 minutos. Antes de usar una se mira cuándo
   * vence y, si ya venció o está por vencer, se piden otras con el grant, que
   * NO gasta un uso del código. No se puede esperar a que `Linking.openURL`
   * falle: el navegador abre igual una URL vencida y muestra el 403.
   *
   * Devuelve null si no hay enlaces que usar; el aviso ya quedó en pantalla.
   */
  const freshLinks = useCallback(async (): Promise<Links | null> => {
    const { links, expiresAt: expiry, galleryId: redeemedGallery } = linksRef.current;
    if (!token || !galleryId || galleryId !== redeemedGallery) return null;
    const stale = expiry === null || !Number.isFinite(expiry) || Date.now() >= expiry - REFRESH_MARGIN_MS;
    if (!stale || !grant) return links;
    try {
      if (!refreshing.current) {
        refreshing.current = refreshDownloads(token, grant).finally(
          () => {
            refreshing.current = null;
          },
        );
      }
      return applyLinks(await refreshing.current);
    } catch (cause) {
      // El grant sigue siendo válido pero el backend ya no entrega nada
      // hasta que se envíe la selección: se vuelve al formulario con el
      // aviso en vez de dejar enlaces viejos en pantalla.
      if (isNeedsSelection(cause)) {
        clearLinks();
        setNeedsSelection(true);
        return null;
      }
      if (cause instanceof ApiError && RETIRED_GRANT_ERRORS.has(cause.code)) clearLinks();
      warnPhotoDelivery("No se pudieron renovar las descargas", cause);
      const key = cause instanceof ApiError ? ERRORS[cause.code] : undefined;
      setError(t(key ?? "errors.generic"));
      return null;
    }
  }, [token, galleryId, grant, applyLinks, clearLinks, t]);

  /**
   * Reporta una foto suelta ya descargada: un solo punto para la regla (con
   * sesión y grant, sin esperarla, sin reintentos). Sin `photoId` —backend
   * anterior— ni siquiera sale la petición.
   */
  const reportSaved = useCallback(
    (photoId: string | null) => {
      if (!token || !grant) return;
      reportPhotoDownloadInBackground(
        (id) => reportPhotoDownload(token, grant, id),
        photoId,
      );
    },
    [token, grant],
  );

  const getPhotoLink = useCallback(async (item: DownloadItem): Promise<PhotoLink> => {
    const links = await freshLinks();
    if (!links) return { kind: "stopped" };
    const link = signedPhotoLink(links.byPhoto, item);
    return link ? { kind: "ready", link } : { kind: "unavailable" };
  }, [freshLinks]);

  const openUrl = useCallback(async (url: string, photoId: string | null = null) => {
    try {
      await Linking.openURL(url);
      reportSaved(photoId);
    } catch (cause) {
      warnPhotoDelivery("No se pudo abrir la descarga", cause);
      setError(t("errors.generic"));
    }
  }, [reportSaved, t]);

  const openPhoto = useCallback(async (item: DownloadItem) => {
    setError(null);
    const photo = await getPhotoLink(item);
    if (photo.kind === "unavailable") {
      setError(t("download.unavailable", { count: 1 }));
    } else if (photo.kind === "ready") {
      await openUrl(photo.link.url, reportablePhotoId(photo.link, item));
    }
  }, [getPhotoLink, openUrl, t]);

  const openZip = useCallback(async () => {
    setError(null);
    const links = await freshLinks();
    if (links?.zipUrl) await openUrl(links.zipUrl);
  }, [freshLinks, openUrl]);

  const clearError = useCallback(() => setError(null), []);
  const deliveryError = useCallback((kind: "save" | "share" | "unavailable") => {
    if (kind === "unavailable") {
      setError(t("download.unavailable", { count: 1 }));
    } else {
      setError(t(kind === "share" ? "download.share.failed" : "errors.generic"));
    }
  }, [t]);
  const resetSelection = useCallback(() => {
    setSelecting(false);
    setPicked(new Set());
  }, []);
  const { outcome: batch, denied, progress, sharing, preparingSave, canShare,
    clearOutcome, saveToPhone, sharePhoto, cancel } =
    usePhotoDelivery({
      galleryId,
      album: albumName(manifest?.studio.name ?? "", manifest?.gallery.title ?? ""),
      getPhotoLink,
      report: reportSaved,
      onStart: clearError,
      onError: deliveryError,
      onSaved: resetSelection,
    });

  const outcome = useMemo(() => batch && downloadLinks
    ? removeUnavailableRetries(batch, downloadLinks.byPhoto)
    : null, [batch, downloadLinks]);

  useEffect(() => {
    if (!outcome && !denied && !error) return;
    if (!items || progress || sharing) return;
    // The native scroll view clamps this to the bottom of its measured content.
    // Respond to footer size changes as well as status changes of the same height.
    const frame = requestAnimationFrame(() => {
      list.current?.scrollToOffset({ offset: listContentHeight, animated: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [outcome, denied, error, items, progress, sharing, listContentHeight]);

  const measureList = useCallback((_: number, height: number) => setListContentHeight(height), []);

  const onRedeem = useCallback(async () => {
    if (!session) return;
    setPending(true);
    setError(null);
    setNeedsSelection(false);
    try {
      const result = await redeemDownloadCode(session.token, code);
      applyLinks(result);
      setSelecting(false);
      setPicked(new Set());
      clearOutcome();
      setGrant(result.grant ?? null);
    } catch (cause) {
      if (isNeedsSelection(cause)) {
        setNeedsSelection(true);
        return;
      }
      const key = cause instanceof ApiError ? ERRORS[cause.code] : undefined;
      setError(t(key ?? "errors.generic"));
    } finally {
      setPending(false);
    }
  }, [session, code, applyLinks, clearOutcome, t]);

  // Miniatura de cada original: la previsualización con marca de agua que la
  // galería ya usa, por código de foto. No se descarga el original para
  // pintarla.
  const photoIdByCode = useMemo(
    () =>
      new Map(
        (manifest?.photos ?? [])
          .filter((photo) => photo.code)
          .map((photo) => [photo.code as string, photo.id]),
      ),
    [manifest?.photos],
  );
  const getPhotoId = useCallback((item: DownloadItem) =>
    item.photoId ?? (item.code ? photoIdByCode.get(item.code) : undefined),
  [photoIdByCode]);
  const requestVisibleThumbs = useCallback(({ viewableItems }: {
    viewableItems: ViewToken<DownloadItem>[];
  }) => {
    const indexes = viewableItems.flatMap(({ index }) => index === null ? [] : [index]);
    if (!items || indexes.length === 0) return;
    const start = Math.max(0, Math.min(...indexes) - THUMB_PREFETCH_MARGIN);
    const end = Math.max(...indexes) + THUMB_PREFETCH_MARGIN + 1;
    const ids = items.slice(start, end).map(getPhotoId).filter((id): id is string => Boolean(id));
    if (ids.length) ensureUrls(ids);
  }, [items, ensureUrls, getPhotoId]);

  const tileWidth = downloadTileWidth(contentWidth);

  const ready = items !== null;

  const { savable, skipped } = useMemo(() => splitSavable(items ?? []), [items]);
  const savableKeys = useMemo(
    () => new Set(savable.map(downloadPhotoKey)),
    [savable],
  );
  const pickedItems = useMemo(() => savable.filter((item) => picked.has(downloadPhotoKey(item))), [savable, picked]);
  const saving = progress !== null;
  const busy = preparingSave || saving || sharing !== null;

  const togglePicked = useCallback((key: string) => {
    clearOutcome();
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, [clearOutcome]);

  const renderPhoto = useCallback<ListRenderItem<DownloadItem>>(({ item, index }) => {
    const key = downloadPhotoKey(item);
    const photoId = getPhotoId(item);
    const props = {
      item, index, width: tileWidth, photoId,
      thumb: photoId ? urls[photoId]?.url : undefined,
      disabled: busy,
    };

    return selecting ? (
      <SelectableTile
        {...props}
        selection={!savableKeys.has(key) ? "unavailable" : picked.has(key) ? "checked" : "unchecked"}
        onPick={togglePicked}
      />
    ) : (
      <DeliveryTile
        {...props}
        sharing={sharing === key}
        container={container}
        onOpen={openPhoto}
        onShare={canShare ? sharePhoto : undefined}
      />
    );
  }, [
    getPhotoId, tileWidth, urls, busy, selecting, savableKeys, picked,
    togglePicked, sharing, openPhoto, canShare, sharePhoto,
  ]);

  const header = (
    <View style={styles.section}>
      {/* La portada de la sesión dice de qué son las fotos; sin portada
          no se pone nada en su lugar. */}
      {cover && !ready ? (
        <Image
          source={{ uri: cover, cacheKey: "gallery-cover" }}
          contentFit="cover"
          transition={220}
          aria-hidden
          style={styles.cover}
        />
      ) : null}

      <View style={styles.heading}>
        <Text style={styles.title} accessibilityRole="header">
          {ready ? t("download.ready") : t("download.title")}
        </Text>
        {!selecting ? (
          <Text style={styles.hint}>
            {t(ready ? "download.readyHint" : "download.hint")}
            {ready && canShare ? ` ${t("download.share.hint")}` : null}
          </Text>
        ) : null}
      </View>

      {ready ? (
        <View style={styles.field}>
          <Text style={styles.label}>{t("download.label")}</Text>
          <Text style={[styles.input, styles.inputReadOnly]} selectable>
            {code}
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.field}>
            <Text style={styles.label} nativeID="download-code-label">
              {t("download.label")}
            </Text>
            <TextInput
              value={code}
              onChangeText={(value) => {
                setCode(value.toUpperCase());
                setError(null);
                setNeedsSelection(false);
              }}
              placeholder={t("download.placeholder")}
              placeholderTextColor={colors.muted}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={20}
              style={[styles.input, error ? styles.inputError : null]}
              accessibilityLabelledBy="download-code-label"
              accessibilityLabel={t("download.label")}
            />
            {error ? (
              <Text style={styles.error} accessibilityRole="alert">
                {error}
              </Text>
            ) : null}
          </View>

          {needsSelection ? (
            <View style={styles.notice} accessibilityRole="alert">
              <Text style={styles.noticeText}>
                {t("download.needsSelection.message")}
              </Text>
              <Button
                variant="ghost"
                label={t("download.needsSelection.action")}
                onPress={() => router.dismissTo("/gallery")}
              />
            </View>
          ) : null}

          <Button
            label={pending ? t("download.redeeming") : t("download.redeem")}
            onPress={() => void onRedeem()}
            loading={pending}
            disabled={code.trim().length === 0}
          />
        </>
      )}
    </View>
  );

  const footer = items ? (
    <View style={styles.sectionEnd}>
      {error ? (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}

      <View style={styles.footer}>
        {savable.length > 0 || saving || outcome || denied ? (
          <View style={styles.save}>
            {saving ? (
              <View
                style={styles.progress}
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel={t("download.save.progressLabel")}
                accessibilityValue={{
                  min: 0,
                  max: progress.total,
                  now: progress.done,
                }}
              >
                <Text style={styles.noticeText} accessibilityLiveRegion="polite">
                  {t("download.save.saving", {
                    done: progress.done,
                    total: progress.total,
                  })}
                </Text>
                <View style={styles.track}>
                  <View
                    style={[
                      styles.fill,
                      {
                        width: `${Math.round((progress.done / progress.total) * 100)}%`,
                      },
                    ]}
                  />
                </View>
                <Button
                  variant="ghost"
                  label={t("download.save.cancel")}
                  onPress={cancel}
                />
              </View>
            ) : selecting ? (
              <>
                <Button
                  label={t("download.save.selected", {
                    count: pickedItems.length,
                  })}
                  disabled={busy || pickedItems.length === 0}
                  onPress={() => void saveToPhone(pickedItems)}
                />
                <Button
                  variant="ghost"
                  label={t("download.save.stopChoosing")}
                  disabled={busy}
                  onPress={() => {
                    resetSelection();
                    clearOutcome();
                  }}
                />
              </>
            ) : savable.length > 0 ? (
              <>
                <Button
                  label={t("download.save.all", { count: savable.length })}
                  disabled={busy}
                  onPress={() => void saveToPhone(savable)}
                />
                {savable.length > 1 ? (
                  <Button
                    variant="ghost"
                    disabled={busy}
                    label={t("download.save.choose")}
                    onPress={() => {
                      setSelecting(true);
                      clearOutcome();
                    }}
                  />
                ) : null}
              </>
            ) : null}

            {selecting && !saving ? (
              <Text style={styles.hint}>{t("download.save.chooseHint")}</Text>
            ) : null}

            {!saving && (outcome || denied) ? (
              <View style={styles.notice} accessibilityRole="alert">
                <Text style={styles.noticeText}>
                  {denied ? t("download.save.denied") : outcome && outcomeText(outcome, t)}
                </Text>
                {denied ? (
                  <Button
                    variant="ghost"
                    label={t("download.save.openSettings")}
                    onPress={() => void Linking.openSettings()}
                  />
                ) : null}
                {outcome && outcome.failed.length > 0 ? (
                  <Button
                    label={t("download.save.retry", { count: outcome.failed.length })}
                    disabled={busy}
                    onPress={() => void saveToPhone(outcome.failed, outcome)}
                  />
                ) : null}
              </View>
            ) : null}

            {skipped.length > 0 ? (
              <Text style={styles.hint}>
                {t("download.save.skipped", { count: skipped.length })}
              </Text>
            ) : null}
          </View>
        ) : null}
        {zipUrl ? (
          <Button
            variant={savable.length > 0 ? "ghost" : "primary"}
            label={t("download.zipAll", { count: items.length })}
            disabled={busy}
            onPress={() => void openZip()}
          />
        ) : null}
        <ProtectedLine
          text={t("protection.downloadHint")}
          align="start"
        />
      </View>
    </View>
  ) : null;

  return (
    <SafeAreaView ref={container} style={styles.safe} edges={["top", "bottom"]}>
      <View
        style={[
          styles.bar,
          { maxWidth: contentWidth },
          isTablet && styles.centered,
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("download.close")}
          onPress={() => router.back()}
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
        >
          <X size={24} color={colors.foreground} strokeWidth={1.25} />
        </Pressable>
      </View>

      <DownloadPhotoGrid
        listRef={list}
        items={items ?? EMPTY_ITEMS}
        contentWidth={contentWidth}
        centerForm={isTablet && !ready}
        header={header}
        footer={footer}
        renderItem={renderPhoto}
        onViewableItemsChanged={requestVisibleThumbs}
        onContentSizeChange={measureList}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  pressed: { opacity: 0.6 },
  bar: { paddingHorizontal: spacing.xs, width: "100%" },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  section: { gap: spacing.lg },
  sectionEnd: { flexGrow: 1, gap: spacing.lg },
  centered: { alignSelf: "center" },
  cover: { height: 168, backgroundColor: colors.surface },
  heading: { gap: spacing.sm },
  title: {
    fontFamily: fonts.serif,
    fontSize: fontSize.xl,
    lineHeight: 36,
    letterSpacing: serifTracking(fontSize.xl),
    color: colors.foreground,
  },
  hint: {
    fontFamily: fonts.sans,
    fontSize: fontSize.sm,
    lineHeight: 22,
    color: colors.muted,
  },
  field: { gap: spacing.sm },
  label: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    lineHeight: 20,
    color: colors.foreground,
  },
  input: {
    height: 56,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.input,
    backgroundColor: colors.surface,
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.md,
    letterSpacing: 1,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  // Ya canjeado: el código se muestra, no se edita.
  inputReadOnly: {
    lineHeight: 54,
    borderColor: colors.border,
    overflow: "hidden",
  },
  notice: {
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  noticeText: {
    fontFamily: fonts.sans,
    fontSize: fontSize.sm,
    lineHeight: 22,
    color: colors.foreground,
  },
  inputError: { borderColor: colors.destructive },
  error: {
    fontFamily: fonts.sans,
    fontSize: fontSize.sm,
    lineHeight: 22,
    color: colors.destructive,
  },
  footer: { marginTop: "auto", gap: 12 },
  save: { gap: 12 },
  progress: { gap: spacing.sm },
  track: { height: 4, backgroundColor: colors.border },
  fill: { height: 4, backgroundColor: colors.primary },
});
