import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Image } from "expo-image";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Check, Download, X } from "lucide-react-native";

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
import { ProtectedLine } from "@/components/protected-line";
import { useGallery } from "@/lib/gallery-context";
import { useLayout } from "@/lib/layout";
import {
  reportablePhotoId,
  reportPhotoDownloadInBackground,
} from "@/lib/photo-download-report";
import { albumName, localFileName, splitSavable } from "@/lib/save-to-phone";
import {
  clearTempFiles,
  createPhoneSaver,
  downloadToCache,
  ensureSavePermission,
  SUPPORTS_ALBUM,
} from "@/lib/save-to-phone-native";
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

const COLUMNS = 3;
const GRID_GAP = spacing.sm;

type Links = Pick<Downloads, "items" | "zipUrl">;

/** Cómo terminó el último «Guardar en el teléfono». */
type SaveOutcome =
  | { kind: "denied" }
  | {
      kind: "done" | "cancelled";
      saved: number;
      failed: number;
      total: number;
      album: string | null;
    };

/**
 * Texto del resultado. En iOS van a la biblioteca sin álbum (con acceso
 * «solo agregar» no se pueden crear álbumes); en Android, al álbum.
 */
function outcomeText(
  outcome: Exclude<SaveOutcome, { kind: "denied" }>,
  t: TFunction,
): string {
  const lines: string[] = [];
  if (outcome.saved > 0) {
    lines.push(
      outcome.kind === "cancelled"
        ? t("download.save.partial", { count: outcome.saved, total: outcome.total })
        : SUPPORTS_ALBUM && outcome.album
          ? t("download.save.doneAlbum", {
              count: outcome.saved,
              album: outcome.album,
            })
          : t("download.save.done", { count: outcome.saved }),
    );
  } else if (outcome.kind === "cancelled") {
    lines.push(t("download.save.cancelled"));
  }
  if (outcome.failed > 0) {
    lines.push(t("download.save.failed", { count: outcome.failed }));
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
  const [items, setItems] = useState<DownloadItem[] | null>(null);
  const [zipUrl, setZipUrl] = useState<string | null>(null);
  const [grant, setGrant] = useState<string | null>(null);
  const [cover, setCover] = useState<string | null>(null);
  // «Guardar en el teléfono»: selección, progreso y resultado.
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [outcome, setOutcome] = useState<SaveOutcome | null>(null);
  const abortSave = useRef<AbortController | null>(null);
  const scroll = useRef<ScrollView>(null);

  // El aviso del resultado (o del permiso) queda bajo los botones, al final
  // de la lista: se baja hasta él para que no quede fuera de la pantalla.
  useEffect(() => {
    if (!outcome) return;
    // Un cuadro después, cuando el aviso ya tiene alto.
    const frame = requestAnimationFrame(() =>
      scroll.current?.scrollToEnd({ animated: true }),
    );
    return () => cancelAnimationFrame(frame);
  }, [outcome]);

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
  const linksRef = useRef<{ links: Links; expiresAt: number | null }>({
    links: { items: [], zipUrl: null },
    expiresAt: null,
  });

  const applyLinks = useCallback((links: Downloads) => {
    const expiry = links.expiresAt ? Date.parse(links.expiresAt) : null;
    linksRef.current = { links, expiresAt: expiry };
    setItems(links.items);
    setZipUrl(links.zipUrl);
  }, []);

  // Si se sale de la pantalla a mitad de un guardado, se corta.
  useEffect(() => () => abortSave.current?.abort(), []);

  // Refresco en vuelo: dos toques con enlaces por vencer comparten la misma
  // petición en vez de lanzar refrescos concurrentes.
  const refreshing = useRef<Promise<Downloads> | null>(null);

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
      setOutcome(null);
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
  }, [session, code, applyLinks, t]);

  /**
   * Las URLs firmadas viven 15 minutos. Antes de usar una se mira cuándo
   * vence y, si ya venció o está por vencer, se piden otras con el grant, que
   * NO gasta un uso del código. No se puede esperar a que `Linking.openURL`
   * falle: el navegador abre igual una URL vencida y muestra el 403.
   *
   * Devuelve null si no hay enlaces que usar; el aviso ya quedó en pantalla.
   */
  const freshLinks = useCallback(async (): Promise<Links | null> => {
    const { links, expiresAt: expiry } = linksRef.current;
    const stale = expiry === null || Date.now() > expiry - REFRESH_MARGIN_MS;
    if (!stale || !session || !grant) return links;
    try {
      if (!refreshing.current) {
        refreshing.current = refreshDownloads(session.token, grant).finally(
          () => {
            refreshing.current = null;
          },
        );
      }
      const fresh = await refreshing.current;
      applyLinks(fresh);
      return fresh;
    } catch (cause) {
      // El grant sigue siendo válido pero el backend ya no entrega nada
      // hasta que se envíe la selección: se vuelve al formulario con el
      // aviso en vez de dejar enlaces viejos en pantalla.
      if (isNeedsSelection(cause)) {
        linksRef.current = { links: { items: [], zipUrl: null }, expiresAt: null };
        setItems(null);
        setZipUrl(null);
        setGrant(null);
        setSelecting(false);
        setOutcome(null);
        setNeedsSelection(true);
        return null;
      }
      const key = cause instanceof ApiError ? ERRORS[cause.code] : undefined;
      setError(t(key ?? "errors.generic"));
      return null;
    }
  }, [session, grant, applyLinks, t]);

  /**
   * Abre un enlace en el sistema. Con `photoIdOf` (una foto suelta, nunca el
   * ZIP) se reporta la descarga cuando `openURL` resuelve —la app no sabe si
   * el navegador terminó de bajarla—, en segundo plano y sin reintentos.
   */
  const open = useCallback(
    async (
      pick: (links: Links) => string | null | undefined,
      photoIdOf?: (links: Links) => string | null,
    ) => {
      setError(null);
      const links = await freshLinks();
      if (!links) return;
      const url = pick(links);
      if (!url) return;
      try {
        await Linking.openURL(url);
        const token = session?.token;
        if (photoIdOf && token && grant) {
          reportPhotoDownloadInBackground(
            (photoId) => reportPhotoDownload(token, grant, photoId),
            photoIdOf(links),
          );
        }
      } catch {
        setError(t("errors.generic"));
      }
    },
    [freshLinks, session, grant, t],
  );

  /**
   * Guarda en Fotos, una por una: se baja el original a la caché, se pasa a
   * Fotos y se borra. Mismas fotos y mismas reglas que la descarga: solo las
   * que entregó el código. Cada foto pide antes sus enlaces vigentes, así que
   * un lote largo sobrevive a que venzan (sin gastar usos).
   */
  const saveToPhone = useCallback(
    async (targets: DownloadItem[]) => {
      if (targets.length === 0 || abortSave.current) return;
      // Se toma el turno antes de pedir el permiso: un segundo toque mientras
      // la alerta del sistema está abierta no lanza otro lote.
      const controller = new AbortController();
      abortSave.current = controller;
      setError(null);
      setOutcome(null);
      let permission;
      try {
        permission = await ensureSavePermission();
      } catch (cause) {
        abortSave.current = null;
        console.warn("No se pudo pedir el permiso de Fotos", cause);
        setError(t("errors.generic"));
        return;
      }
      if (permission === "denied") {
        abortSave.current = null;
        setOutcome({ kind: "denied" });
        return;
      }

      const album = albumName(
        manifest?.studio.name ?? "",
        manifest?.gallery.title ?? "",
      );
      const saver = createPhoneSaver(album);
      const total = targets.length;
      let saved = 0;
      let failed = 0;
      let stopped = false;
      setProgress({ done: 0, total });
      try {
        for (const [i, item] of targets.entries()) {
          if (controller.signal.aborted) break;
          const links = await freshLinks();
          if (!links) {
            stopped = true;
            break;
          }
          const link = links.items.find((x) => x.name === item.name);
          const url = link?.url;
          try {
            if (!url) throw new Error(`Sin enlace para ${item.name}`);
            const file = await downloadToCache(
              url,
              localFileName(item.name, i),
              controller.signal,
            );
            try {
              await saver.save(file);
              saved += 1;
              // Ya quedó guardada: se reporta suelta, sin esperarla (el lote
              // sigue bajando) y sin reintentos. Las fallidas/canceladas no
              // llegan aquí; sin photoId (backend anterior) no hay reporte.
              const token = session?.token;
              if (token && grant) {
                reportPhotoDownloadInBackground(
                  (photoId) => reportPhotoDownload(token, grant, photoId),
                  reportablePhotoId(link, item),
                );
              }
            } finally {
              if (file.exists) file.delete();
            }
          } catch (cause) {
            if (controller.signal.aborted) break;
            console.warn("No se pudo guardar la foto en el teléfono", cause);
            failed += 1;
          }
          setProgress({ done: i + 1, total });
        }
      } finally {
        abortSave.current = null;
        setProgress(null);
        try {
          clearTempFiles();
        } catch (cause) {
          console.warn("No se pudo limpiar la caché de fotos", cause);
        }
      }
      // Sin enlaces (código revocado, favoritas pendientes) el aviso de ese
      // problema ya está en pantalla; uno de «guardado» lo taparía.
      if (stopped && saved === 0) return;
      setOutcome({
        kind: controller.signal.aborted || stopped ? "cancelled" : "done",
        saved,
        failed,
        total,
        album: saver.album,
      });
      if (!controller.signal.aborted && failed === 0) {
        setSelecting(false);
        setPicked(new Set());
      }
    },
    [freshLinks, manifest?.studio.name, manifest?.gallery.title, session, grant, t],
  );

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
  const thumbIds = useMemo(
    () =>
      (items ?? [])
        .map((item) => (item.code ? photoIdByCode.get(item.code) : undefined))
        .filter((id): id is string => Boolean(id)),
    [items, photoIdByCode],
  );
  useEffect(() => {
    if (thumbIds.length > 0) ensureUrls(thumbIds);
  }, [thumbIds, ensureUrls]);

  const tileWidth =
    (contentWidth - spacing.md * 2 - GRID_GAP * (COLUMNS - 1)) / COLUMNS;

  const ready = items !== null;

  const { savable, skipped } = useMemo(() => splitSavable(items ?? []), [items]);
  const savableNames = useMemo(
    () => new Set(savable.map((item) => item.name)),
    [savable],
  );
  const pickedItems = savable.filter((item) => picked.has(item.name));
  const saving = progress !== null;

  const togglePicked = useCallback((name: string) => {
    setOutcome(null);
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }, []);

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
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

      <ScrollView
        ref={scroll}
        contentContainerStyle={[
          styles.content,
          { maxWidth: contentWidth },
          // En tablet el contenido se centra en el hueco: sin esto queda
          // colgando arriba con media pantalla en blanco debajo.
          isTablet && styles.centeredFill,
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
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
          <Text style={styles.hint}>
            {ready ? t("download.readyHint") : t("download.hint")}
          </Text>
        </View>

        {ready ? (
          <>
            <View style={styles.field}>
              <Text style={styles.label}>{t("download.label")}</Text>
              <Text style={[styles.input, styles.inputReadOnly]} selectable>
                {code}
              </Text>
            </View>

            <View style={styles.grid}>
              {items.map((item, i) => {
                const label = t("download.photo", { number: i + 1 });
                const photoId =
                  item.photoId ??
                  (item.code ? photoIdByCode.get(item.code) : undefined);
                const thumb = photoId ? urls[photoId]?.url : undefined;
                // Al elegir fotos, el toque marca en vez de abrir el enlace.
                // Los RAW no se pueden elegir: no van a Fotos.
                const pickable = selecting && savableNames.has(item.name);
                const isPicked = pickable && picked.has(item.name);
                return (
                  <Pressable
                    key={item.name}
                    accessibilityRole={selecting ? "checkbox" : "button"}
                    accessibilityState={
                      selecting
                        ? { checked: isPicked, disabled: !pickable || saving }
                        : undefined
                    }
                    accessibilityLabel={
                      item.code
                        ? `${label}, ${t("gallery.photoCode", { code: item.code })}`
                        : label
                    }
                    disabled={selecting && (!pickable || saving)}
                    onPress={() =>
                      selecting
                        ? togglePicked(item.name)
                        : void open(
                            (links) =>
                              links.items.find((x) => x.name === item.name)?.url,
                            (links) =>
                              reportablePhotoId(
                                links.items.find((x) => x.name === item.name),
                                item,
                              ),
                          )
                    }
                    style={({ pressed }) => [
                      { width: tileWidth },
                      pressed && styles.pressed,
                      selecting && !pickable && styles.unpickable,
                    ]}
                  >
                    <View style={styles.thumb}>
                      {thumb && photoId ? (
                        <Image
                          source={{ uri: thumb, cacheKey: photoId }}
                          cachePolicy="memory-disk"
                          contentFit="cover"
                          transition={140}
                          style={styles.thumbImage}
                        />
                      ) : null}
                      {pickable ? (
                        <View
                          style={[styles.check, isPicked && styles.checkOn]}
                          aria-hidden
                        >
                          {isPicked ? (
                            <Check
                              size={16}
                              color={colors.onPrimary}
                              strokeWidth={2}
                            />
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                    <View style={styles.thumbLabel}>
                      <Text style={styles.itemLabel} numberOfLines={1}>
                        {label}
                      </Text>
                      {selecting ? null : (
                        <Download
                          size={20}
                          color={colors.foreground}
                          strokeWidth={1.25}
                        />
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {error ? (
              <Text style={styles.error} accessibilityRole="alert">
                {error}
              </Text>
            ) : null}

            <View style={styles.footer}>
              {savable.length > 0 ? (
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
                        onPress={() => abortSave.current?.abort()}
                      />
                    </View>
                  ) : selecting ? (
                    <>
                      <Button
                        label={t("download.save.selected", {
                          count: pickedItems.length,
                        })}
                        disabled={pickedItems.length === 0}
                        onPress={() => void saveToPhone(pickedItems)}
                      />
                      <Button
                        variant="ghost"
                        label={t("download.save.stopChoosing")}
                        onPress={() => {
                          setSelecting(false);
                          setPicked(new Set());
                          setOutcome(null);
                        }}
                      />
                    </>
                  ) : (
                    <>
                      <Button
                        label={t("download.save.all", { count: savable.length })}
                        onPress={() => void saveToPhone(savable)}
                      />
                      {savable.length > 1 ? (
                        <Button
                          variant="ghost"
                          label={t("download.save.choose")}
                          onPress={() => {
                            setSelecting(true);
                            setOutcome(null);
                          }}
                        />
                      ) : null}
                    </>
                  )}

                  {selecting && !saving ? (
                    <Text style={styles.hint}>{t("download.save.chooseHint")}</Text>
                  ) : null}

                  {outcome ? (
                    <View style={styles.notice} accessibilityRole="alert">
                      <Text style={styles.noticeText}>
                        {outcome.kind === "denied"
                          ? t("download.save.denied")
                          : outcomeText(outcome, t)}
                      </Text>
                      {outcome.kind === "denied" ? (
                        <Button
                          variant="ghost"
                          label={t("download.save.openSettings")}
                          onPress={() => void Linking.openSettings()}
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
                  onPress={() => void open((links) => links.zipUrl)}
                />
              ) : null}
              <ProtectedLine
                text={t("protection.downloadHint")}
                align="start"
              />
            </View>
          </>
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
      </ScrollView>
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
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    gap: spacing.lg,
    width: "100%",
  },
  centered: { alignSelf: "center" },
  centeredFill: { alignSelf: "center", justifyContent: "center" },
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
  // Retícula de 3 como la maqueta: miniatura 2:3 y cartela con línea de 1px.
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GRID_GAP },
  thumb: { aspectRatio: 2 / 3, backgroundColor: colors.surface },
  thumbImage: { flex: 1 },
  thumbLabel: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    height: 44,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  itemLabel: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  footer: { marginTop: "auto", gap: 12 },
  save: { gap: 12 },
  unpickable: { opacity: 0.4 },
  // Marca de selección: círculo sobre la esquina de la miniatura.
  check: {
    position: "absolute",
    top: spacing.xs,
    right: spacing.xs,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.onPrimary,
    backgroundColor: "rgba(15, 15, 15, 0.25)",
    alignItems: "center",
    justifyContent: "center",
  },
  checkOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  progress: { gap: spacing.sm },
  track: { height: 4, backgroundColor: colors.border },
  fill: { height: 4, backgroundColor: colors.primary },
});
