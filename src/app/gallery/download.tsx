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
import { Download, X } from "lucide-react-native";

import {
  ApiError,
  fetchCover,
  redeemDownloadCode,
  refreshDownloads,
  type DownloadItem,
  type Downloads,
} from "@/api/client";
import { Button } from "@/components/button";
import { ProtectedLine } from "@/components/protected-line";
import { useGallery } from "@/lib/gallery-context";
import { useLayout } from "@/lib/layout";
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
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [cover, setCover] = useState<string | null>(null);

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

  const applyLinks = useCallback((links: Downloads) => {
    setItems(links.items);
    setZipUrl(links.zipUrl);
    setExpiresAt(links.expiresAt ? Date.parse(links.expiresAt) : null);
  }, []);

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
   * Las URLs firmadas viven 15 minutos. Antes de abrir una se mira cuándo
   * vence y, si ya venció o está por vencer, se piden otras con el grant, que
   * NO gasta un uso del código. No se puede esperar a que `Linking.openURL`
   * falle: el navegador abre igual una URL vencida y muestra el 403.
   */
  const open = useCallback(
    async (pick: (links: Links) => string | null | undefined) => {
      setError(null);
      let links: Links = { items: items ?? [], zipUrl };
      const stale =
        expiresAt === null || Date.now() > expiresAt - REFRESH_MARGIN_MS;
      if (stale && session && grant) {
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
          links = fresh;
        } catch (cause) {
          // El grant sigue siendo válido pero el backend ya no entrega nada
          // hasta que se envíe la selección: se vuelve al formulario con el
          // aviso en vez de dejar enlaces viejos en pantalla.
          if (isNeedsSelection(cause)) {
            setItems(null);
            setZipUrl(null);
            setExpiresAt(null);
            setGrant(null);
            setNeedsSelection(true);
            return;
          }
          const key = cause instanceof ApiError ? ERRORS[cause.code] : undefined;
          setError(t(key ?? "errors.generic"));
          return;
        }
      }
      const url = pick(links);
      if (!url) return;
      try {
        await Linking.openURL(url);
      } catch {
        setError(t("errors.generic"));
      }
    },
    [items, zipUrl, expiresAt, session, grant, applyLinks, t],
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
                const photoId = item.code ? photoIdByCode.get(item.code) : undefined;
                const thumb = photoId ? urls[photoId]?.url : undefined;
                return (
                  <Pressable
                    key={item.name}
                    accessibilityRole="button"
                    accessibilityLabel={
                      item.code
                        ? `${label}, ${t("gallery.photoCode", { code: item.code })}`
                        : label
                    }
                    onPress={() =>
                      void open(
                        (links) =>
                          links.items.find((x) => x.name === item.name)?.url,
                      )
                    }
                    style={({ pressed }) => [
                      { width: tileWidth },
                      pressed && styles.pressed,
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
                    </View>
                    <View style={styles.thumbLabel}>
                      <Text style={styles.itemLabel} numberOfLines={1}>
                        {label}
                      </Text>
                      <Download
                        size={20}
                        color={colors.foreground}
                        strokeWidth={1.25}
                      />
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
              {zipUrl ? (
                <Button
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
});
